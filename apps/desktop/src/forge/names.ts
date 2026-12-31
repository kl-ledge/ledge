/** A login as a name: « lea.martin » reads « Lea Martin ». */
export const personName = (login: string): string => login.split(/[ .]/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase() + w.slice(1)).join(' ') || login;
export const firstName = (login: string): string => personName(login).split(' ')[0]!;
