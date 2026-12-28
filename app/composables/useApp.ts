// What the app calls itself (admin page, Settings). The server writes it into every page (server/plugins/name.ts), so it is there before the first answer.
export const APP = (typeof document === 'undefined' ? undefined : document.querySelector<HTMLMetaElement>('meta[name="application-name"]')?.content) || 'Rankarr'
