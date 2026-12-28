// What the app calls itself (APP_NAME), and the type that isn't anime or Asian (WESTERN_NAME). The server writes them into every page
// (server/plugins/name.ts), so they are there before the first answer.
const said = (name: string) => typeof document === 'undefined' ? undefined : document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content
export const APP = said('application-name') || 'Rankarr'
export const WESTERN = said('western-name') || 'Western'
