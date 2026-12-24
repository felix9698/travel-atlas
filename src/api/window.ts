// The heartbeat must start even if the application or its dictionaries fail to load.
export const windowId = crypto.randomUUID()

// Bound to this document, including a keepalive draft sent while unloading.
export function archiveHeaders(): Record<string,string> {
  const id=globalThis.document?.querySelector<HTMLMetaElement>('meta[name="travel-archive"]')?.content
  return id ? {'X-Travel-Archive':id} : {}
}
