async function requestFavorites(payload, signal) {
  const response = await fetch('/api/favorites', payload ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  } : { signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.message || 'Les favoris sont momentanément indisponibles.');
  }
  return data;
}

export async function mountFavoriteButton(riderId, organization) {
  const panel = document.querySelector('#rider-favorite-panel');
  const button = document.querySelector('#rider-favorite-button');
  const status = document.querySelector('#rider-favorite-status');
  let saved;
  try {
    const { favorites } = await requestFavorites();
    saved = favorites.some((favorite) => favorite.rider_id === riderId.toLowerCase());
  } catch {
    return;
  }

  function updateButton() {
    button.setAttribute('aria-pressed', String(saved));
    button.textContent = saved ? '★ Retirer de mes pilotes' : '☆ Ajouter à mes pilotes';
  }

  updateButton();
  panel.hidden = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = '';
    try {
      await requestFavorites({ action: saved ? 'remove' : 'add', riderId, organization });
      saved = !saved;
      updateButton();
      status.textContent = saved ? 'Ajouté à Mes pilotes.' : 'Pilote retiré.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

let accountRequest;

export async function showFavoriteRiders(signedIn) {
  accountRequest?.abort();
  const request = new AbortController();
  accountRequest = request;
  const list = document.querySelector('#favorite-rider-list');
  const count = document.querySelector('#favorite-rider-count');
  const status = document.querySelector('#favorite-rider-status');
  list.replaceChildren();
  count.textContent = '';
  status.textContent = '';
  if (!signedIn) return;

  status.textContent = 'Chargement des favoris…';
  try {
    const { favorites } = await requestFavorites(undefined, request.signal);
    if (request.signal.aborted) return;
    let remaining = favorites.length;

    function updateCount() {
      count.textContent = `${remaining}/10`;
      status.textContent = remaining ? '' : 'Ajoute des favoris depuis les fiches pilotes.';
    }

    for (const rider of favorites) {
      const name = [rider.first_name, rider.last_name].filter(Boolean).join(' ') || 'Fiche pilote';
      const row = document.createElement('li');
      const link = document.createElement('a');
      const remove = document.createElement('button');
      const params = new URLSearchParams({ id: rider.rider_id, org: rider.organization_code });
      link.href = `/pilote.html?${params}`;
      link.textContent = name;
      remove.type = 'button';
      remove.textContent = 'Retirer';
      remove.setAttribute('aria-label', `Retirer ${name} de mes pilotes`);
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        try {
          await requestFavorites({ action: 'remove', riderId: rider.rider_id }, request.signal);
          if (request.signal.aborted) return;
          row.remove();
          remaining -= 1;
          updateCount();
        } catch (error) {
          if (request.signal.aborted) return;
          status.textContent = error.message;
          remove.disabled = false;
        }
      });
      row.append(link, remove);
      list.append(row);
    }
    updateCount();
  } catch (error) {
    if (!request.signal.aborted) status.textContent = error.message;
  }
}
