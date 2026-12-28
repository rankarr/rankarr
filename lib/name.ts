// What the app calls itself, everywhere people see it: pages, notifications, the icon on a phone. Its own file: the pages can't read this one (app/composables/useApp.ts).
export const APP = process.env.APP_NAME?.trim() || 'Rankarr'
