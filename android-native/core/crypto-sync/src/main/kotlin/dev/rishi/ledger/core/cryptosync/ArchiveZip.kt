package dev.rishi.ledger.core.cryptosync

import dev.rishi.ledger.core.model.LedgerSnapshot
import dev.rishi.ledger.core.model.MediaAsset
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

data class ImportedZipResult(
    val snapshot: LedgerSnapshot,
    val imageBytesBySha256: Map<String, ByteArray>,
    val skippedImages: Int,
)

/**
 * 与旧版 src/domain/sync/archiveZip.ts 字节级兼容的 ZIP 备份导入导出：
 * - ledger.json 位于根目录（已剔除本机私有键）
 * - 照片按 assets/${sha256}.webp 固定路径存放（即使 mimeType 为 image/jpeg）
 * - 校验总解压上限（32 MiB ledger / 256 MiB archive）、重复名、路径遍历与 SHA-256。
 */
object ArchiveZip {
    const val MAX_ARCHIVE_BYTES = 256 * 1024 * 1024

    private val SHA256_HEX_REGEX = Regex("^[0-9a-f]{64}$")

    fun exportZip(
        snapshot: LedgerSnapshot,
        readAssetBytes: (MediaAsset) -> ByteArray?,
    ): ByteArray {
        val clean = LedgerNormalize.withoutSecrets(snapshot)
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zos ->
            zos.setLevel(6)
            zos.putNextEntry(ZipEntry("ledger.json"))
            zos.write(LedgerCanonicalJson.encodeSnapshot(clean).toByteArray(Charsets.UTF_8))
            zos.closeEntry()

            val writtenPaths = HashSet<String>()
            for (asset in clean.assets) {
                if (asset.isDeleted || !SHA256_HEX_REGEX.matches(asset.sha256)) continue
                val entryName = "assets/${asset.sha256}.webp"
                if (!writtenPaths.add(entryName)) continue
                val bytes = readAssetBytes(asset) ?: continue
                zos.putNextEntry(ZipEntry(entryName))
                zos.write(bytes)
                zos.closeEntry()
            }
        }
        return out.toByteArray()
    }

    fun importZip(zipBytes: ByteArray): ImportedZipResult {
        val seenNames = HashSet<String>()
        var ledgerBytes: ByteArray? = null
        val rawAssets = LinkedHashMap<String, ByteArray>()
        var totalDecompressed = 0L

        ZipInputStream(ByteArrayInputStream(zipBytes)).use { zis ->
            var entry = zis.nextEntry
            while (entry != null) {
                val name = entry.name
                if (name.contains("..") || name.startsWith("/") || name.startsWith("\\")) {
                    throw CryptoProtocolException("Illegal ZIP entry path: $name")
                }
                if (!seenNames.add(name)) {
                    throw CryptoProtocolException("Duplicate ZIP entry: $name")
                }
                if (!entry.isDirectory) {
                    val limit = if (name == "ledger.json") CloudCrypto.MAX_LEDGER_BYTES.toLong() else MAX_ARCHIVE_BYTES.toLong()
                    val data = readBounded(zis, minOf(limit, MAX_ARCHIVE_BYTES - totalDecompressed))
                    totalDecompressed += data.size
                    if (name == "ledger.json") {
                        ledgerBytes = data
                    } else if (name.startsWith("assets/")) {
                        rawAssets[name] = data
                    }
                }
                zis.closeEntry()
                entry = zis.nextEntry
            }
        }

        val jsonBytes = ledgerBytes ?: throw CryptoProtocolException("ZIP archive missing ledger.json")
        val parsed = LedgerCanonicalJson.decodeSnapshot(jsonBytes.toString(Charsets.UTF_8))
        val verifiedImages = LinkedHashMap<String, ByteArray>()
        val keptAssets = mutableListOf<MediaAsset>()
        var skipped = 0

        for (asset in parsed.assets) {
            if (asset.isDeleted) {
                keptAssets.add(asset)
                continue
            }
            if (!SHA256_HEX_REGEX.matches(asset.sha256)) {
                skipped++
                continue
            }
            val bytes = rawAssets["assets/${asset.sha256}.webp"]
            val sizeOk = bytes != null && bytes.size.toLong() == asset.sizeBytes
            val shaOk = bytes != null && CryptoPrimitives.sha256Hex(bytes) == asset.sha256
            if (bytes != null && sizeOk && shaOk) {
                verifiedImages[asset.sha256] = bytes
                keptAssets.add(asset)
            } else {
                skipped++
            }
        }

        return ImportedZipResult(
            snapshot = parsed.copy(assets = keptAssets),
            imageBytesBySha256 = verifiedImages,
            skippedImages = skipped,
        )
    }

    private fun readBounded(zis: ZipInputStream, maxRemaining: Long): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        var readTotal = 0L
        while (true) {
            val n = zis.read(buf)
            if (n < 0) break
            readTotal += n
            if (readTotal > maxRemaining) {
                throw CryptoProtocolException("ZIP entry exceeds size limit")
            }
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }
}
