declare module 'virtual:mock-pack' {
  export const PACK: { id: string; manifest: unknown; images: Record<string, { mime: string; data: string }>; bytes: number };
}
declare module 'virtual:mock-previews' {
  export const PREVIEWS: Record<string, string | undefined>;
}
