export const riderPath = /^\/pilotes\/([a-f0-9-]{36})\/?$/i;
export const rankingsPath = /^\/classements(?:\/([a-z0-9-]+))?\/?$/;

export function riderUrl(id, organization = 'ffc') {
  const path = '/pilotes/' + encodeURIComponent(id);
  return organization === 'ffc' ? path : path + '?' + new URLSearchParams({ org: organization });
}

export function trackSlug(name) {
  return name.normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'piste';
}
