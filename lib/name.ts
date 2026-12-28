// What the app calls itself, everywhere people see it: pages, notifications, the icon on a phone. Its own file: the pages can't read this one (app/composables/useApp.ts).
export const APP = process.env.APP_NAME?.trim() || 'Rankarr'
// What everything is called that isn't anime or Asian: the types `western` and, for films, `live`.
export const WESTERN = process.env.WESTERN_NAME?.trim() || 'Western'
