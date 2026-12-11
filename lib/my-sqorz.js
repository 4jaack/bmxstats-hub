export function isPineRiversTrack(event, track) {
  return /pine rivers/i.test(String(event.accountName || ''))
    || /nolan park/i.test(String(track.trackName || ''));
}
