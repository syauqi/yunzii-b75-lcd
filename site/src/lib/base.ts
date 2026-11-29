const base = import.meta.env.BASE_URL.replace(/\/+$/, "")

/** Prefix a site-relative path with the configured base path. */
export function withBase(path: string): string {
  return `${base}/${path.replace(/^\/+/, "")}`
}
