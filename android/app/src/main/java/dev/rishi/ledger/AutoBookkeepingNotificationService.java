package dev.rishi.ledger;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Base64;
import android.util.Log;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class AutoBookkeepingNotificationService extends NotificationListenerService {

    private static final String TAG = "RishiAutoBook";
    private static final String PREFS = "rishi_auto_bookkeeping";
    private static final String STATE = "sealed_state_v1";
    private static final String KEY_ALIAS = "rishi_auto_bookkeeping_queue_v1";
    private static final int IV_BYTES = 12;
    private static final int LIMIT = 200;
    private static final int DEDUP_MS = 120_000;
    private static final ExecutorService WRITER = Executors.newSingleThreadExecutor();
    // Same allowlist as PAYMENT_PLATFORMS in the TypeScript parser.
    private static final Set<String> DEFAULT_PACKAGES = new HashSet<>(Arrays.asList(
        "com.tencent.mm", "com.eg.android.AlipayGphone", "com.unionpay", "cmb.pb", "com.icbc",
        "com.chinamworld.bocmbci", "com.chinamworld.main", "com.android.bankabc",
        "com.bankcomm.Bankcomm", "com.pingan.paces.ccms", "com.ecitic.bank.mobile"
    ));
    private static final Pattern WECHAT_TITLE = Pattern.compile(
        "^(?:微信支付|微信收款助手|微信收款商业版|微信转账|微信红包|微信支付收款助手)(?:\\s*[：:·-]?\\s*(?:支付成功|支付通知|交易提醒|收款通知|收款到账|退款通知|退款到账|到账通知|扣费成功|零钱明细|红包到账))?$"
    );
    private static final Pattern ALIPAY_TITLE = Pattern.compile(
        "^(?:支付宝|支付宝收款|花呗|余额宝|支付宝收款助手)(?:\\s*[：:·-]?\\s*(?:交易提醒|支付成功|支付通知|收款通知|收款到账|到账通知|退款通知|退款到账|付款成功|扣款通知|扣款成功))?$|^(?:收钱到账通知|支付宝自动扣款)$"
    );
    private static final Pattern PAYMENT = Pattern.compile(
        "(?:付款|支付|消费)(?!方式|提醒|账户|账号|方|人(?!民币)|码)|付费|支出|(?:收款|收钱)(?:成功|到账|金额|(?=\\s*[:：¥\\d]))|已收款|收入|扣[款费]|退款(?:到账|成功|金额|入账|(?=\\s*[:：¥\\d]))|已退款|退[回还]|到账金额|入账|转[入出]|红包到账|收到[^\\n，。；]{0,20}(?:转账|红包|款项)|借记|贷记|实付|冲正"
    );
    private static final Pattern WALLET_NAME = Pattern.compile("^(?:微信支付收款助手|微信收款商业版|微信收款助手|微信支付|微信转账|微信红包|支付宝收款助手|支付宝)");
    private static final Pattern AMOUNT = Pattern.compile(
        "(?<![\\d.])(?:[+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?\\s*元|(?:¥|CNY|RMB|人民币)\\s*[+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?(?![\\d.]|,\\d))",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern NON_PAYMENT_AMOUNT = Pattern.compile(
        "(?:可用(?:余额|额度)|余额|原(?:订单|交易|支付|付款|消费)金额|订单原价|优惠金额)\\s*(?:为|是)?\\s*[:：]?\\s*$"
    );
    private static final Pattern IRRELEVANT = Pattern.compile(
        "验证码|校验码|动态口令|优惠券|满\\d+减|限时抢|领红包|物流|正在派送|已签收|余额不足|(?:支付|付款|收款|交易|扣款|退款|转账|消费|入账|授权)(?:已)?(?:失败|取消|未成功)|未(?:支付|付款|到账)|待(?:支付|付款|领取|确认|到账)|请(?:支付|付款|领取|确认收款)|退款(?:申请|处理中|待入账)|(?:账单|还款)(?:提醒|已出)|美元|港币|欧元|日元|HKD|USD|EUR|JPY",
        Pattern.CASE_INSENSITIVE
    );

    @Override
    public void onNotificationPosted(StatusBarNotification sbn, RankingMap rankings) {
        if (!DEFAULT_PACKAGES.contains(sbn.getPackageName())) return;
        Notification notification = sbn.getNotification();
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0 || Notification.CATEGORY_MESSAGE.equals(notification.category)) return;
        Ranking ranking = new Ranking();
        if (android.os.Build.VERSION.SDK_INT >= 30 && rankings != null && rankings.getRanking(sbn.getKey(), ranking) && ranking.isConversation()) return;
        Context context = getApplicationContext();
        WRITER.execute(() -> {
            try {
                store(context, sbn);
            } catch (GeneralSecurityException | IOException | JSONException error) {
                // Do not log the notification, plaintext, ciphertext, or the originating app.
                Log.e(TAG, "Could not store a payment notification: " + error.getClass().getSimpleName());
            }
        });
    }

    private static String text(Bundle extras, String key, int limit) {
        CharSequence value = extras.getCharSequence(key);
        return value == null ? "" : Normalizer.normalize(value.subSequence(0, Math.min(limit, value.length())), Normalizer.Form.NFKC).trim();
    }

    private static String paymentBody(Bundle extras, String title, JSONArray ignored) {
        String expanded = text(extras, Notification.EXTRA_BIG_TEXT, 1024);
        String compact = text(extras, Notification.EXTRA_TEXT, 1024);
        String whole = title + "\n" + expanded + "\n" + compact;
        if (IRRELEVANT.matcher(whole).find()) return "";
        for (int index = 0; index < ignored.length(); index++) {
            if (whole.contains(ignored.optString(index))) return "";
        }
        String actionTitle = WALLET_NAME.matcher(title).replaceFirst("");
        for (String body : new String[] { expanded, compact }) {
            if (!PAYMENT.matcher(actionTitle + "\n" + body).find()) continue;
            Matcher amounts = AMOUNT.matcher(body);
            while (amounts.find()) {
                String prefix = body.substring(Math.max(0, amounts.start() - 22), amounts.start());
                if (!NON_PAYMENT_AMOUNT.matcher(prefix).find()) return body;
            }
        }
        return "";
    }

    private static synchronized void store(Context context, StatusBarNotification sbn) throws GeneralSecurityException, IOException, JSONException {
        JSONObject state = read(context);
        String packageName = sbn.getPackageName();
        if (!state.optBoolean("enabled") || !contains(state.getJSONArray("packages"), packageName)) return;
        Bundle extras = sbn.getNotification().extras;
        if (extras == null || extras.containsKey(Notification.EXTRA_MESSAGES) || extras.containsKey(Notification.EXTRA_CONVERSATION_TITLE)) return;
        String title = text(extras, Notification.EXTRA_TITLE, 120);
        if (packageName.equals("com.tencent.mm") && !WECHAT_TITLE.matcher(title).matches()) return;
        if (packageName.equals("com.eg.android.AlipayGphone") && !ALIPAY_TITLE.matcher(title).matches()) return;
        String body = paymentBody(extras, title, state.getJSONArray("ignoreKeywords"));
        if (body.isEmpty()) return;

        long postedAt = sbn.getPostTime();
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        String key = hash(digest, sbn.getKey());
        String contentHash = hash(digest, packageName + "\n" + title + "\n" + body.replaceAll("\\s+", " "));
        JSONArray recent = state.getJSONArray("recent");
        for (int index = 0; index < recent.length(); index++) {
            JSONObject previous = recent.getJSONObject(index);
            long previousTime = previous.getLong("postedAt");
            if (key.equals(previous.getString("key")) && postedAt == previousTime ||
                contentHash.equals(previous.getString("hash")) && Math.abs(postedAt - previousTime) <= DEDUP_MS) return;
        }

        JSONObject item = new JSONObject().put("key", key).put("packageName", packageName)
            .put("title", title).put("text", body).put("postedAt", postedAt);
        JSONArray items = state.getJSONArray("items");
        appendBounded(items, item);
        appendBounded(recent, new JSONObject().put("key", key).put("hash", contentHash).put("postedAt", postedAt));
        write(context, state);
        AutoBookkeepingPlugin.onQueued(item, items.length());
    }

    static synchronized JSONObject readStatus(Context context) throws GeneralSecurityException, IOException, JSONException {
        JSONObject state = read(context);
        return new JSONObject().put("enabled", state.optBoolean("enabled")).put("pendingCount", state.getJSONArray("items").length());
    }

    static synchronized void configure(Context context, boolean enabled, JSONArray packages, JSONArray ignored)
        throws GeneralSecurityException, IOException, JSONException {
        JSONArray allowed = new JSONArray();
        for (int index = 0; index < packages.length(); index++) {
            String name = packages.getString(index);
            if (DEFAULT_PACKAGES.contains(name) && !contains(allowed, name)) allowed.put(name);
        }
        JSONArray keywords = new JSONArray();
        for (int index = 0; index < ignored.length(); index++) {
            String word = Normalizer.normalize(ignored.getString(index), Normalizer.Form.NFKC).trim();
            if (!word.isEmpty()) keywords.put(word);
        }
        JSONObject state = read(context);
        write(context, state.put("enabled", enabled).put("packages", allowed).put("ignoreKeywords", keywords));
    }

    static synchronized JSONArray drainPending(Context context) throws GeneralSecurityException, IOException, JSONException {
        JSONObject state = read(context);
        JSONArray items = state.getJSONArray("items");
        if (items.length() > 0) write(context, state.put("items", new JSONArray()));
        return items;
    }

    static synchronized void clearPending(Context context) throws GeneralSecurityException, IOException, JSONException {
        JSONObject state = read(context);
        if (state.getJSONArray("items").length() > 0 || state.getJSONArray("recent").length() > 0) {
            write(context, state.put("items", new JSONArray()).put("recent", new JSONArray()));
        }
    }

    private static boolean contains(JSONArray array, String value) {
        for (int index = 0; index < array.length(); index++) {
            if (value.equals(array.optString(index))) return true;
        }
        return false;
    }

    private static void appendBounded(JSONArray array, JSONObject item) {
        if (array.length() >= LIMIT) array.remove(0);
        array.put(item);
    }

    private static String hash(MessageDigest digest, String value) {
        return Base64.encodeToString(digest.digest(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static JSONObject emptyState() throws JSONException {
        return new JSONObject().put("enabled", false).put("packages", new JSONArray(DEFAULT_PACKAGES))
            .put("ignoreKeywords", new JSONArray()).put("items", new JSONArray()).put("recent", new JSONArray());
    }

    private static SecretKey key(boolean renew) throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!renew) return (SecretKey) store.getKey(KEY_ALIAS, null);
        // A missing state starts a new queue, including after discarding one with an invalidated key.
        if (store.containsAlias(KEY_ALIAS)) store.deleteEntry(KEY_ALIAS);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return generator.generateKey();
    }

    private static JSONObject read(Context context) throws IOException, JSONException {
        SharedPreferences prefs = preferences(context);
        try {
            String saved = prefs.getString(STATE, null);
            if (saved == null) return emptyState();
            SecretKey key = key(false);
            if (key != null) {
                byte[] bytes = Base64.decode(saved, Base64.NO_WRAP);
                if (bytes.length < IV_BYTES + 16) throw new IllegalArgumentException("Truncated queue state");
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, bytes, 0, IV_BYTES));
                JSONObject state = new JSONObject(new String(cipher.doFinal(bytes, IV_BYTES, bytes.length - IV_BYTES), StandardCharsets.UTF_8));
                state.getBoolean("enabled");
                state.getJSONArray("packages");
                state.getJSONArray("ignoreKeywords");
                state.getJSONArray("items");
                state.getJSONArray("recent");
                return state;
            }
            // Android backup can restore the ciphertext without its installation-local key.
            Log.w(TAG, "Discarding payment queue without its installation key");
        } catch (IllegalArgumentException | JSONException | GeneralSecurityException damagedState) {
            Log.w(TAG, "Discarding unreadable payment queue: " + damagedState.getClass().getSimpleName());
        }
        if (!prefs.edit().remove(STATE).commit()) throw new IOException("Could not discard unreadable payment queue");
        return emptyState();
    }

    private static void write(Context context, JSONObject state) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(!preferences(context).contains(STATE)));
        byte[] encrypted = cipher.doFinal(state.toString().getBytes(StandardCharsets.UTF_8));
        byte[] bytes = ByteBuffer.allocate(IV_BYTES + encrypted.length).put(cipher.getIV()).put(encrypted).array();
        if (!preferences(context).edit().putString(STATE, Base64.encodeToString(bytes, Base64.NO_WRAP)).commit()) {
            throw new IOException("Could not write payment queue");
        }
    }
}
