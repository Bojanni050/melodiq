/**
 * Where to fetch an APIMart audio file from.
 *
 * APIMart hands out CDN URLs (getapib.org, on Alibaba Cloud) that the
 * production host cannot reach: its route into the Chinese networks is
 * blackholed, while other hosts can. A small forwarding proxy on the tailnet
 * fetches the file for us, so when APIMART_AUDIO_PROXY is set the download is
 * sent there with the original URL in `x-target-url`; unset keeps the direct
 * download that development machines use.
 *
 * The proxy only forwards APIMart's own file hosts and listens on the tailnet
 * address, so it is not an open proxy.
 */
export interface ApimartAudioRequest {
  url: string;
  headers: Record<string, string>;
}

export function apimartAudioRequest(audioUrl: string): ApimartAudioRequest {
  const proxy = process.env.APIMART_AUDIO_PROXY?.trim();
  if (!proxy) return { url: audioUrl, headers: {} };
  return {
    url: proxy.endsWith("/") ? proxy : `${proxy}/`,
    headers: { "x-target-url": audioUrl },
  };
}
