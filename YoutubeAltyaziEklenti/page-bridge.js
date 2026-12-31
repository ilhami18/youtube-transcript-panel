window.addEventListener("message", (event) => {
  if (event.source !== window || event.data?.type !== "YT_SUB_REQUEST_TRACKS") return;

  const player = document.getElementById("movie_player");
  const resp = typeof player?.getPlayerResponse === "function" ? player.getPlayerResponse() : null;
  const tracks = resp?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];

  const cleanTracks = tracks.map((t) => ({
    languageCode: t.languageCode,
    name: t.name?.simpleText || t.languageCode,
    kind: t.kind || "",
    baseUrl: t.baseUrl
  }));

  window.postMessage(
    { type: "YT_SUB_TRACKS_RESPONSE", requestId: event.data.requestId, tracks: cleanTracks },
    "*"
  );
});
