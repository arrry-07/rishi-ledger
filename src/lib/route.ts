import { ROUTES, type Route } from '../app-context'

export interface Place { page: Route; /** 设置里的二级地址：#settings/<id> */ section?: string }

export function readPlace(hash: string): Place {
  const [name, section] = hash.replace(/^#/, '').split('/')
  const page = ROUTES.find((item) => item === name) ?? 'today'
  return page === 'settings' && section ? { page, section } : { page }
}
