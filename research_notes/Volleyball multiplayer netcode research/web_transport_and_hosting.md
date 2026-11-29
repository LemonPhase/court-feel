# Web transport, signaling, relay, matchmaking and hosting options for a small real-time browser game (as of 2026-11-29)

Reading notes for the report writer:

- All facts were retrieved on 2026-11-29. Every price and browser-support claim is dated to that retrieval unless a different date is given.
- Source confidence marker on each finding: **[F]** = the linked page was fetched and read in this session. **[S]** = the claim comes from a search-engine summary of the linked page, and the page itself was not opened. Several vendor sites could not be reached from the research sandbox (supabase.com, colyseus.io, doc.photonengine.com, rivet.dev, fly.io, webrtc.ventures), so their numbers are all [S] and should be re-checked on the live page before money is committed.
- Scale assumed throughout: tens to low hundreds of concurrent players, rooms of 2 to 4, 30 to 60 Hz small packets.

## 1. Transports in the browser in 2026 (WebSocket, WebRTC DataChannel, WebTransport, anything new)

### Takeaway
WebTransport became Baseline in March 2026 when Safari 26.4 shipped it, but it is client-to-server only and needs iOS/macOS 26.4 or later, so it does not help a host-in-browser model and still needs a WebSocket fallback on a dedicated server. WebRTC DataChannel remains the only browser-to-browser transport and the only universally available unreliable one; WebSocket is the simplest and most portable client-server transport, with head-of-line blocking that is real but poorly quantified in public measurements.

### Cited Findings

WebTransport status
- MDN lists WebTransport as "Baseline 2026": "since March 2026, this feature works across the latest devices and browser versions". [S] — [MDN WebTransport API](https://developer.mozilla.org/docs/Web/API/WebTransport_API)
- Safari 26.4 (March 2026) is the first Safari with WebTransport, on macOS and on iOS/iPadOS. The OS version decides it: an older OS has no WebTransport at all. [S] — [webrtc.ventures, April 2026](https://webrtc.ventures/2026/04/webtransport-is-now-baseline-what-it-means-for-real-time-media/); [WebKit Features for Safari 26.4](https://webkit.org/?p=17862); [caniuse](https://caniuse.com/webtransport)
- A claim that Safari 17 / iOS 17 supported WebTransport exists on a vendor blog and contradicts the Baseline data; treat it as wrong. [S] — [videosdk.live](https://www.videosdk.live/developer-hub/webtransport/safari-webtransport); contradicted by [web-features explorer](https://web-platform-dx.github.io/web-features-explorer/features/webtransport/)
- Firefox has supported WebTransport since Firefox 114 (desktop and Android). Firefox 155 (released 2026-09-01) added `WebTransport.draining` and `createSendGroup()`. [S] — [Mozilla bug 1709355](https://bugzilla.mozilla.org/show_bug.cgi?id=1709355); [Firefox 155 release notes](https://developer.mozilla.org/en-US/Firefox/Releases/155)
- "WebTransport reached Baseline in March 2026, but the implementation is uneven"; a November 2026 guide warns that server libraries sometimes trail browsers by a draft revision, which shows up as handshake failures. A 2025 bug shows a Firefox client failing against a Deno WebTransport server. [S] — [webrtc.ventures](https://webrtc.ventures/2026/04/webtransport-is-now-baseline-what-it-means-for-real-time-media/); [Mozilla bug 1955877](https://bugzilla.mozilla.org/show_bug.cgi?id=1955877)
- WebTransport's "suitability is strongest for client-server topologies rather than peer-to-peer". [S] — [websocket.org comparison](https://websocket.org/comparisons/webtransport/)
- Server side: Deno ships a WebTransport module in the runtime (`deno_web` source imports QUIC and WebTransport connect/accept). Node.js has no built-in WebTransport; a third-party project describes its Node path (a NAPI polyfill) as "still settling". No source found for Bun or Cloudflare Workers support. [S] — [deno_web 0.244.0 source](https://docs.rs/crate/deno_web/0.244.0/source/webtransport.js); [doc.moq.dev](https://doc.moq.dev/lib/js/env/native)
- Interop 2026 includes WebTransport as a focus area (title only seen). [S] — [WebKit: Announcing Interop 2026](https://webkit.org/?p=17818)

WebSocket
- WebSocket runs on TCP: one lost segment holds back every later message, even independent ones. One reference puts loss on modern networks under 0.1% and a retransmission at 10 to 30 ms. [S] — [websocket.org: WebSocket vs TCP](https://websocket.org/reference/websocket-vs-tcp/)
- The only side-by-side experiment found: a 2023 local test streaming 2,500 coordinates from Go servers to a browser with 15% simulated loss. WebSocket visibly stalled from head-of-line blocking; WebTransport delivered more messages than WebRTC; WebRTC showed what looked like sender-side head-of-line blocking. No latency percentiles were published, so it is qualitative. [S] — [Sh3b0/realtime-web](https://github.com/Sh3b0/realtime-web)
- `WebSocketStream` (streams and back-pressure for WebSocket): Chrome's docs say Chrome is the only browser that implements it; the only Firefox/Safari signal found is "no public signals" from 2019. It does not change TCP semantics. [S] — [Chrome docs: WebSocketStream](https://developer.chrome.com/docs/capabilities/web-apis/websocketstream)

WebRTC DataChannel
- Data channels run on SCTP over DTLS over UDP and support ordered or unordered delivery and partial reliability, which avoids most head-of-line stalls. [S] — [websocket.org comparison](https://websocket.org/comparisons/webtransport/)
- Setup cost: a July 2026 IETF draft states the current stack "incurs 4 RTTs before media can be sent and 6 RTTs before the data channel opens", not counting signaling or candidate gathering. A December 2025 draft (SNAP) proposes removing the SCTP handshake to save up to two round trips; another (SPED) piggybacks DTLS on STUN. These are Internet-Drafts, not shipped behaviour. [S] — [draft-uberti-tsvwg-warp-00](https://www.ietf.org/archive/id/draft-uberti-tsvwg-warp-00.html); [draft-hancke-tsvwg-snap-00](https://datatracker.ietf.org/doc/html/draft-hancke-tsvwg-snap-00)
- iOS Safari: WebRTC is suspended when the screen locks or Safari goes to the background; a backgrounded tab may have JavaScript stopped. Developers expect data-only connections to be killed in the background. Sources are forum threads and old WebKit bugs (2019 to 2023), with no Apple confirmation or fix found. [S] — [Apple Developer Forums 774239](https://developer.apple.com/forums/thread/774239); [Apple Developer Forums 799259](https://developer.apple.com/forums/thread/799259); [WebKit bug 189503](https://bugs.webkit.org/show_bug.cgi?id=189503)
- Cloudflare's TURN FAQ says allocations can be disrupted by maintenance or routing changes and "clients should support ICE restart". [F] — [Cloudflare Realtime TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)

Anything new
- `RTCQuicTransport` ran as a Chrome origin trial from Chrome 73 through M75; the results do not show it ever shipping. [S] — [Chrome blog: RTCQuicTransport](https://developer.chrome.com/blog/rtcquictransport-api)
- The Local Peer-to-Peer API is a WICG community-group draft (TAG review requested February 2024 by Intel), not a shipped feature. [S] — [WICG Local Peer-to-Peer](https://wicg.github.io/local-peer-to-peer); [TAG review 932](https://tag-github-bot.w3.org/gh/w3ctag/design-reviews/932)

### Inferences
- Host-in-browser model: WebRTC DataChannel is the only fit. Use two channels on one peer connection: `{ordered: false, maxRetransmits: 0}` for inputs/snapshots and a default reliable ordered channel for events. A WebSocket relay through a small server is the only non-WebRTC fallback, because WebTransport and WebSocket both need a server endpoint.
- Dedicated-server model: WebSocket first (works everywhere, every host supports it), with the protocol designed so that a late packet is harmless (send full recent input history and delta-from-acked snapshots, never rely on one message). WebTransport datagrams are now a realistic upgrade path but exclude every iPhone not yet on iOS 26.4, so they cannot be the only transport in 2026 to 2027. WebRTC to a server (geckos.io style) gives UDP-like delivery to all browsers at the price of a native dependency and UDP port exposure on the host.
- For a 2 to 4 player game the 6-RTT data-channel handshake is a one-off join cost (well under a second on a 50 ms path once candidates are gathered). The join wait is dominated by signaling and ICE gathering, not by the handshake.
- Because a transport interface is already planned, the cheap insurance is to keep the wire protocol transport-agnostic (datagram-like messages plus a reliable stream), so a P2P DataChannel, a relayed WebSocket and a server WebTransport session can all carry it.

### Gaps
- No rigorous public measurement of WebSocket head-of-line stalls for 60 Hz game traffic was found (p50/p99 under 0.1 to 2% loss). The honest position is "mechanism certain, magnitude unmeasured"; a `tc netem` test of the actual protocol is the way to get a number.
- Per-packet overhead of DTLS + SCTP + DataChannel framing was not sourced in this session.
- Chrome's first WebTransport version (commonly given as Chrome 97, January 2022) was not re-verified in this session.
- Server-side WebTransport libraries for Go (`webtransport-go`), Rust (`wtransport`) and Node (`@fails-components/webtransport`) are known from prior knowledge but their 2026 maintenance state was not verified. No evidence either way for Cloudflare Workers or Bun acting as a WebTransport server.
- iOS-specific data-channel behaviour on iOS 18/26 (beyond backgrounding) has no recent source.

## 2. P2P realities: TURN share, relay providers and prices, bandwidth cost, latency of P2P vs relayed vs client-server

### Takeaway
Plan for roughly 10 to 20% of peer pairs needing a relay (higher on mobile carrier NAT and institutional networks), which makes TURN mandatory, but at this game's bitrate the relay is effectively free: Cloudflare Realtime TURN gives 1,000 GB/month free and $0.05/GB after, against a need of tens of megabytes per relayed player-hour.

### Cited Findings

How often a relay is needed
- Callstats.io data reported on webrtcHacks (2016): 22% of conferences needed some kind of TURN relay. [S] — [webrtcHacks usage stats](https://webrtchacks.com/usage-stats/)
- "Most large vendors I've spoken to report 20% TURN relay traffic" (mailing-list anecdote). [S] — [discuss-webrtc thread](https://groups.google.com/g/discuss-webrtc/c/5d_EJwM6iJM)
- Vendor guidance: "10 to 20% of WebRTC connections require TURN relay", higher on corporate and mobile networks. [S] — [Metered: what is a TURN server](https://www.metered.ca/blog/what-is-a-turn-server/)
- Twilio estimate cited by an aggregation: about 85% direct, about 15% relayed. [S] — [sover-docs annex](https://sover-docs.pages.dev/annex-webrtc-p2p-direct-connection-rates-mobile-home-nat)
- Measurement caveat from a WebRTC engineer: counting relay use at the moment ICE connects can be wrong because the selected candidate pair may still change. [S] — [Hancke: what kind of TURN server is being used](https://medium.com/@fippo/what-kind-of-turn-server-is-being-used-d67dbfc2ff5d)
- Modern comparison point outside WebRTC: Tailscale reports direct NAT traversal success "well north of 90%" in typical conditions, and falls back to relays when both sides are behind hard NAT (and in some hard-plus-easy pairings). [S] — [Tailscale: NAT traversal improvements pt 1](https://tailscale.com/blog/nat-traversal-improvements-pt-1); [Tailscale connection types](https://tailscale.com/kb/1257/connection-types)
- Mobile carriers and large ISPs commonly use carrier-grade NAT; a troubleshooting page says carrier CGNAT on hotspots uses endpoint-dependent (symmetric) mapping, so hole-punching fails when the other side is also restrictive. Anecdotal, not a measured rate. [S] — [Tailscale device connectivity](https://tailscale.com/docs/reference/device-connectivity.md); [APNIC: NAT traversal and CGNATs](https://blog.apnic.net/2022/05/03/how-nat-traversal-works-concerning-cgnats/)
- An academic measurement of libp2p hole punching (different system) found a 70% ± 7.1% conditional success rate for the hole-punching stage. [S] — [arXiv 2604.12484](https://arxiv.org/pdf/2604.12484)

Relay providers and prices
- Cloudflare Realtime TURN: first 1,000 GB/month free (allowance shared with the SFU), then $0.05/GB. Only data sent from the Cloudflare edge to the TURN client is billed; inbound from the client is free. `stun.cloudflare.com` is free and unlimited. Anycast to the nearest location; hundreds of locations. Credentials expire after at most 48 hours and are minted server-side. Soft limits per client: roughly 5 to 10 kpps and 50 to 100 Mbps before drops. No IPv6 relay addresses. [F] — [Cloudflare Realtime TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/); [Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/pricing/)
- Twilio Network Traversal: STUN free; TURN $0.40/GB (US, Europe), $0.60/GB (Singapore, Tokyo, Mumbai), $0.80/GB (Sydney, São Paulo). [S] — [Twilio STUN/TURN pricing](https://www.twilio.com/en-us/stun-turn/pricing)
- Metered.ca: paid plans such as 150 GB for $99/month ($0.40/GB overage) and 500 GB for $199/month ($0.20/GB overage); usage counts ingress plus egress. Its Open Relay project advertises 20 GB/month of free TURN; the general pricing page instead shows a 500 MB free trial tier, and an older post says 50 GB. Conflicting, check the dashboard. [S] — [Metered pricing](https://metered.ca/pricing); [Open Relay](https://metered.ca/tools/openrelay/)
- Xirsys: free tier reported as unlimited STUN plus 500 MB/month TURN in one region (aggregator, checked June 2026); cheapest paid plan reported as $39/month with 50 GB. Vendor page not seen. [S] — [agentdeals: Xirsys](https://agentdeals.dev/vendor/xirsys); [freetier.co: Xirsys](https://freetier.co/directory/products/xirsys)
- Self-hosted coturn: a May 2026 third-party guide estimates $0.02 to $0.09/GB of cloud egress plus the fixed server. [S] — [Fora Soft TURN bandwidth calculator](https://www.forasoft.com/learn/video-streaming/articles-streaming/turn-bandwidth-calculator)
- PeerJS's free cloud broker does not provide a TURN server. [S] — [PeerJS FAQ](https://peerjs.com/client/faq)

Latency
- Sample round-trip times: Amsterdam to Paris about 10 ms; Paris to New York about 84 ms; Paris to Singapore about 159 ms. Rule of thumb about 1 ms RTT per 100 km of fibre, real paths longer. [S] — [Scaleway: understanding network latency](https://www.scaleway.com/en/blog/understanding-network-latency)
- When both peers use Cloudflare TURN, traffic between Cloudflare edges can ride Cloudflare's backbone; each allocation is homed at the data centre nearest that client. [F] — [Cloudflare Realtime TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)

### Inferences
- Bandwidth, with an assumed 200 bytes on the wire per packet (payload plus IP/UDP/DTLS/SCTP headers; the overhead figure is an assumption, not sourced): 60 packets/s is about 12 kB/s, about 96 kbit/s, about 43 MB per hour per direction per link. At 30 Hz halve it.
- Relay cost at that rate: Cloudflare bills only edge-to-TURN-client data, so one relayed link costs about 43 MB of billable data per hour. The 1,000 GB free allowance covers on the order of 20,000 relayed link-hours per month. Past the allowance it is about $0.002 per relayed link-hour. Even Twilio's $0.40/GB is under 2 cents per relayed link-hour. Metered's 20 GB (if still offered) is about 460 relayed link-hours.
- So TURN price is not a decision factor at this scale. The real costs of TURN are (a) a server-side secret, which needs one small function to mint short-lived credentials, and (b) one more thing to monitor.
- The "10 to 20%" figure is old (2016-era) and from video-call populations. For a game whose players are often on phones over cellular or on campus networks, assume the upper end or worse, and treat "works relayed" as a first-class tested path, not an edge case.
- Latency comparison for two players in the same country: direct P2P is the shortest possible path (often 10 to 40 ms). Relayed through an anycast TURN at each player's nearest edge adds a few milliseconds, not tens. Client-server through one fixed region adds the detour to that region for both players, which is negligible if the region is on their continent and 80 ms or more if it is across an ocean.
- A player-host topology means the non-host players' latency to the simulation is one P2P hop, while the host has zero. That asymmetry (host advantage) is a design concern separate from infrastructure.

### Gaps
- No large-scale relay-rate measurement newer than about 2016 to 2020 was found, and none broken down by mobile carrier NAT, university (eduroam) or corporate networks.
- No measured comparison of P2P vs TURN-relayed vs edge client-server latency for game traffic was found; the comparison above is reasoning from path geometry.
- Whether Cloudflare bills traffic in the peer-to-relayed-address direction as well was read from the FAQ wording ("data sent from the Cloudflare edge to the TURN client") and should be confirmed on a first invoice.
- Twilio, Metered and Xirsys prices are from search summaries, not the live pages.

## 3. Signaling and lobby for P2P (PeerJS, Trystero, simple-peer, Supabase Realtime, Firebase, Durable Objects/PartyKit, Vercel in 2026, room-code UX)

### Takeaway
Signaling for a 2 to 4 player room is a few dozen small messages, so the existing Supabase account (Realtime Broadcast/Presence: free tier 200 connections, 100 messages/s, 2 million messages/month) covers it at zero cost, and a hibernating Cloudflare Durable Object does the same on the Workers Free plan. Vercel Functions gained WebSocket support in 2026 (public beta 22 June, reported GA 20 October), but connections are pinned to one instance with no shared state and are cut at the function's maximum duration (300 s on Hobby), so Vercel alone is still not a room server.

### Cited Findings

Vercel in 2026
- "WebSockets are available on all plans." A connection is pinned to one Function instance; Fluid compute lets one instance hold many connections. Requires Fluid compute (default for projects created on or after 2025-04-23). Docs last updated 2026-08-10. [F] — [Vercel docs: WebSockets](https://vercel.com/docs/functions/websockets)
- "WebSocket connections close when a Vercel Function reaches its maximum duration." New connections are not guaranteed to reach the same instance; after a new deployment, existing connections stay on the old deployment until they close. Vercel tells you to keep rooms, presence and pub/sub in an external store such as Redis. [F] — [Vercel docs: WebSockets](https://vercel.com/docs/functions/websockets)
- Maximum duration with Fluid compute: Hobby 300 s default and maximum; Pro/Enterprise 300 s default, 800 s maximum, 1,800 s extended maximum (beta). Default region is a single region (`iad1`), changeable. Docs last updated 2026-08-24. [F] — [Vercel docs: Functions limits](https://vercel.com/docs/functions/limitations)
- Public beta announced 2026-06-22; billing follows normal Function pricing, and under Active CPU pricing only time spent processing messages is billed, not idle connection time. [F] — [Vercel changelog: WebSocket support public beta](https://vercel.com/changelog/websocket-support-is-now-in-public-beta)
- General availability reported for 2026-10-20 by a third-party tracker and listed in Vercel's community weekly of 2026-10-26; the GA changelog entry itself was not opened. [S] — [createwith.com](https://createwith.com/tool/vercel/updates/vercel-makes-websocket-support-generally-available); [Vercel community weekly](https://community.vercel.com/t/vercel-weekly-october-26-2026/51439)
- An independent test during the beta saw a connection dropped after about 5 minutes 10 seconds without a clean close. [S] — [Classmethod test](https://dev.classmethod.jp/en/articles/vercel-functions-websocket-public-beta-verification/)
- Rivet announced Rivet Actors running on Vercel Functions on 2025-10-17, presented as bringing WebSocket servers to Vercel; actors run as a Function invocation. [S] — [Rivet changelog](https://www.rivet.dev/changelog/2025-10-17-rivet-actors-vercel/)

Supabase Realtime
- Limits by plan: Free 200 concurrent connections, 100 messages/s, 100 channel joins/s, 20 presence messages/s; Pro 500 connections, 500 messages/s; Pro without spend cap/Team 10,000 connections, 2,500 messages/s. 100 channels per connection. Broadcast payload cap 256 KB on Free, 3,000 KB on Pro and above. Exceeding the message rate disconnects clients; supabase-js reconnects when throughput falls. [S] — [Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits)
- Pricing: Free plan includes 2 million messages and 200 peak connections with no overage billing; Pro/Team include 500 peak connections; overage $2.50 per million messages and $10 per 1,000 peak connections (billed in whole packages). A third-party summary says Pro includes 5 million messages and starts at $25/month. [S] — [Supabase Realtime pricing](https://supabase.com/docs/guides/realtime/pricing); [Ably comparison](https://ably.com/compare/ably-vs-supabase)

Cloudflare Durable Objects / PartyKit as a signaling room
- Durable Objects are available on the Workers Free plan (SQLite backend only): 100,000 requests/day and 13,000 GB-s/day. Incoming WebSocket messages are billed 20:1 (100 messages = 5 requests); outgoing messages and protocol pings are free; a connection is one request. Idle objects eligible for hibernation are not billed for duration. [F] — [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/); [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- PartyKit joined Cloudflare in April 2024. With hibernation the per-room connection limit rises from 100 to 32,000. A third-party guide describes PartyServer as the self-hosted library form that runs on your own Workers account. No 2026 status update found. [S] — [PartyKit blog](https://blog.partykit.io/posts/partykit-is-joining-cloudflare/); [PartyKit hibernation guide](https://docs.partykit.io/guides/scaling-partykit-servers-with-hibernation/)

Libraries
- Trystero (version 0.27.0 per its migration guide): signaling strategies Nostr, MQTT, BitTorrent, Supabase, Firebase and a self-hosted WebSocket relay (`ws-relay`), swapped by a one-line import. Public decentralized relays by default, nothing to deploy. Offers are encrypted with AES-256-GCM before reaching a relay. `maxUsers` plus `password` gives a seat-capped room with a `room-full` error. Sends strings, JSON, Blobs and TypedArrays with chunking and back-pressure. Full mesh by default. A NAT traversal guide covers TURN configuration. [F] — [Trystero README](https://raw.githubusercontent.com/dmotz/trystero/main/README.md)
- PeerJS: client 1.5.5 is the current npm version (about a year old at crawl time). The free cloud broker (`0.peerjs.com`) is donation-funded with no SLA and no TURN; outage threads exist (April 2022 and earlier) and a later issue reports connection delays of 6 minutes or more while the status page was green. Self-hosting PeerServer (npm `peer`, Docker) is the usual mitigation. [S] — [PeerJS on npm](https://npmjs.com/package/peerjs); [PeerJS issue 1350](https://github-users.yhajoa.workers.dev/peers/peerjs/issues/1350); [PeerJS issue 671](https://www.github.com/peers/peerjs/issues/671); [comparison article written by a competitor](https://dev.to/alakkadshaw/peerjs-alternatives-in-2026-free-turn-auto-reconnect-and-which-webrtc-library-to-actually-pick-14ad)
- simple-peer: Snyk marks it inactive, last release (9.11.1) three to four years ago, still about 178,000 weekly downloads. [S] — [Snyk: simple-peer](https://security.snyk.io/package/npm/simple-peer)
- Poki Netlib (`@poki/netlib`, MIT): P2P WebRTC data channels with reliable and unreliable channels, a lobby system (create, join by code, `joinOrCreate` with a maximum player count, filtering), automatic reconnection and TURN fallback. Poki hosts the signaling server and TURN (Cloudflare TURN) free of charge; the signaling server is a self-hostable Go binary with PostgreSQL. README calls it "Production Ready" but lists API stability as still open. [F] — [poki/netlib README](https://raw.githubusercontent.com/poki/netlib/main/README.md)

Room-code and invite UX
- CrazyGames SDK: `game.inviteLink({ roomId, ... })` builds an invite URL, `getInviteParam` reads it on arrival; the docs warn the invite button must be used only for joining a multiplayer session. The Defold extension notes the invite button is deprecated in favour of "Room Data", where the game tells the SDK its room so the portal's own join UI works. [S] — [CrazyGames SDK: game](https://docs.crazygames.com/sdk/html5-v3/game); [CrazyGames multiplayer requirements](https://docs.crazygames.com/requirements/multiplayer/); [Defold CrazyGames extension](https://defold.com/extension-crazygames/game)
- Poki SDK: `PokiSDK.shareableURL({})` creates a shareable URL with parameters. [S] — [Poki SDK](https://sdk.poki.com/)

### Inferences
- Signaling load is tiny: one room creation, a join, an offer, an answer and perhaps 5 to 15 trickled ICE candidates per peer pair. A 4-player star around the host is three such handshakes. Supabase's free 100 messages/s and 2 million messages/month are orders of magnitude above that; the binding free-tier limit is 200 concurrent connections, and that only matters if clients stay subscribed to the channel during play. Closing the signaling channel once the data channel is open (reopening on reconnect) removes even that.
- Supabase Realtime is not usable as the game transport: 60 Hz from two players is 120 messages/s for one room, above the whole project's free 100 messages/s, and it is TCP through one region.
- Vercel-only signaling is awkward rather than impossible: two friends' sockets can land on different instances with no shared memory, so a store is needed anyway, and at that point Supabase Realtime (which is the store plus the push channel) is less code. A Vercel Function is still the natural place for the one server-side secret this stack needs: minting short-lived Cloudflare TURN credentials (a Supabase Edge Function does the same job).
- Ranking of signaling options for this developer: (1) Supabase Realtime Broadcast + Presence, own code, existing account; (2) Trystero with the Supabase strategy or Poki Netlib if a ready-made room/lobby API is preferred over owning 200 lines of handshake code; (3) a hibernating Durable Object room, which is the better choice if a WebSocket relay fallback or a later authoritative room is likely, because the same object can become both. PeerJS's public broker and simple-peer are the two to avoid in 2026 (no SLA and no TURN; unmaintained).
- Trystero's default public Nostr/BitTorrent relays remove all backend, but they put room discovery on infrastructure nobody in this project controls, and a 6-character room code maps to a guessable topic. Fine for a jam, weak for something that should keep working.
- Room-code pattern that fits every option above: host creates a room and gets a short code (4 to 6 characters from an unambiguous alphabet) plus a link `…/?room=CODE`; the code is the channel/object name; presence shows who is in; the link doubles as the web-portal invite parameter, which is the shape both CrazyGames and Poki SDKs expect.

### Gaps
- Supabase Realtime Broadcast latency (publish to receive) was not sourced; Supabase publishes a benchmarks page that could not be opened. How broadcast fan-out is counted toward the message quota (one send to N subscribers) was also not confirmed.
- Firebase (Realtime Database/Firestore as a signaling path): no current pricing or limits were retrieved in this session.
- Whether Poki's free hosted signaling and TURN may be used by games not published on Poki is not stated in the README.
- Trystero's exact latest release date and the content of its signaling comparison guide were not retrieved.
- Vercel's GA changelog entry and any GA-time changes to limits were not opened; the Hobby 300 s cut-off is from the limits page dated 2026-08-24.

## 4. Managed real-time game backends usable from a TypeScript browser client

### Takeaway
For a solo developer who wants the existing TypeScript simulation to run server-side, the realistic choices are a Cloudflare Durable Object per room (about $5/month base plus under 1 cent per room-hour, runs near the first player, WebSocket only), or a small Node/Bun process on a VPS or Fly machine (about €4 to $6/month per region, any transport, optionally with Colyseus as the room framework). Hathora is gone (shut down May 2026), Photon's browser SDK is limited to the 20 CCU free tier and cannot run custom TypeScript server logic, and several others (Heroic Cloud, Playroom, Multisynq) have pricing that could not be verified.

### Cited Findings

Cloudflare Durable Objects (and PartyKit/PartyServer on top)
- Paid plan ($5/month minimum): 1 million requests/month included then $0.15 per million; 400,000 GB-s/month duration included then $12.50 per million GB-s; duration is billed on a fixed 128 MB while the object is active. Incoming WebSocket messages count 20:1 toward requests; outgoing are free. Cloudflare's own worked examples put an always-active WebSocket workload at $419.30/month ($412.50 of it duration) and a hibernating one (1 second active per minute) at $20.65/month; the number of objects in those examples was not captured, so use them only to see that duration dominates when objects never sleep. [F] — [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- Free plan: 100,000 requests/day, 13,000 GB-s/day, SQLite storage backend only. [F] — [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- CPU: 30 s per invocation by default, configurable up to 5 minutes; "each incoming HTTP request or WebSocket message resets the remaining available CPU time to 30 seconds". Soft limit of 1,000 requests/s per object. Received WebSocket message size up to 32 MiB. [F] — [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- Hibernation only happens when no `setTimeout`/`setInterval` callbacks are pending, so a running tick loop keeps the object billable; alarms are the suggested scheduling mechanism for hibernatable objects. [S] — [Durable Object lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)
- Placement: created near the first `get()` request; optional location hints (`wnam`, `enam`, `sam`, `weur`, `eeur`, `apac`, `apac-ne`, `apac-se`, `oc`, `afr`, `me`), best effort, first call only; objects do not currently move after creation. [F] — [Durable Objects data location](https://developers.cloudflare.com/durable-objects/reference/data-location/)
- Cloudflare has published a post on building real-time games with Workers, Durable Objects and Unity (title only seen). [S] — [Cloudflare blog](https://blog.cloudflare.com/building-real-time-games-using-workers-durable-objects-and-unity)

Colyseus
- Colyseus Cloud starts at $15/month with managed SSL, no CCU/DAU/MAU limits and unlimited bandwidth; billing is by subscription with upfront provisioning. The official FAQ says there is no auto-scaling at the moment (upgrade the instance in the dashboard); a comparison site claiming auto-scaling conflicts with that. [S] — [Colyseus pricing](https://colyseus.io/pricing); [Colyseus Cloud pricing and billing](https://docs.colyseus.io/cloud/pricing-billing)

Photon
- Free tier for Realtime/PUN-class products is 20 CCU; the free 100 CCU plan is documented as Fusion and Quantum only, one application per studio, not combinable with paid CCU plans. A 200 CCU bundle (100 paid plus 100 free) is $95 for one year. A third-party catalogue claiming the 100 CCU free plan covers Realtime contradicts Photon's docs. [S] — [Photon pricing docs](https://doc.photonengine.com/photon/current/pricing); [Photon blog: 200 CCU Plus](https://blog.photonengine.com/?p=5965); contradicted by [apis.io listing](https://apis.io/plans/photonengine/photonengine-plans-pricing/)

Hathora
- Hathora announced on 2026-03-04 that it would discontinue game hosting and shut the platform within 90 days; shutdown is dated 2026-05-05. The team was acquired by Fireworks AI (AI inference). Customers were pointed to GameFabric by Nitrado; Stormgate lost its online modes as a result. Sources are mostly competitor migration pages and trade press. [S] — [Nitrado/Hathora transition press release](https://www.gamespress.com/zh-CN/Nitrado-and-Hathora-collaborate-on-customer-transition-to-GameFabric); [PCWorld](https://www.pcworld.com/article/3105695/ai-is-coming-for-your-online-gaming-servers-next.html); [Wccftech on Stormgate](https://wccftech.com/stormgate-losing-online-modes-after-server-partner-bought-by-ai-company/amp/); [Edgegap: switch from Hathora](https://docs.edgegap.com/docs/tools-and-integrations/switch-from-hathora)

Edgegap
- On-demand container hosting at $0.00115 per vCPU per minute, $0 when idle, egress $0.10/GB; free trial tier; matchmaker free tier for integration testing. [S] — [Edgegap pricing](https://edgegap.com/pricing); [Edgegap 2025 offering changes](https://edgegap.com/blog/announcement-offering-changes-for-2025)

Rivet
- Apache-2.0 open-source actor platform (self-hostable) with a managed cloud. Rivet Cloud is reported with a $0 free tier including up to 100,000 awake actor hours/month; an aggregator lists "free, then $20/month"; another says four usage-based plans (checked 2026-09-30). Figures conflict and the live page could not be opened. WebSocket hibernation is in beta and off by default. [S] — [Rivet README](https://raw.githubusercontent.com/rivet-dev/rivet/main/README.md); [Rivet Cloud](https://www.rivet.dev/cloud/)

Nakama / Heroic Cloud
- Heroic Cloud's pricing page shows no dollar amounts in the retrieved results; a third-party tracker (checked October 2026) puts the lowest paid tier at $600/month, possibly for the separate Satori product. No DAU/MAU/CCU limits on any plan per another profile. [S] — [Heroic Cloud pricing](https://heroiclabs.com/pricing); [toolradar: Nakama](https://toolradar.com/tools/nakama/pricing)

Playroom Kit
- Third-party directories report a free tier and a $10/month "Lite" plan priced by monthly active users, with usage-priced add-ons; one review says it suits party and casual games "but not competitive real-time games". The official pricing page was not found by search. [S] — [dev-tools-portal: Playroom Kit](https://dev-tools-portal.pages.dev/tools/playroom-kit/); [toolbit: Playroom](https://www.toolbit.ai/ai-tool/playroom)

Multisynq (Croquet)
- The `@multisynq/client` README says to get a free API key and that the library synchronizes apps over Multisynq's "global DePIN network" of community-run synchronizer nodes rewarded with tokens. No current price list was found; the older Croquet pricing page describes a free developer tier and pay-as-you-go. [S] — [@multisynq/client README](https://unpkg.com/@multisynq/client@1.0.4/README.md); [Croquet pricing](https://croquet.io/pricing)

Generic compute
- Fly.io: shared-cpu-1x with 256 MB is listed at $0.0030/hour, $2.19/month in the cheapest regions (Ashburn, Secaucus), with regional multipliers elsewhere; a "2026 pricing update" raised RAM prices. [S] — [Fly.io pricing](https://fly.io/pricing); [Fly.io 2026 pricing update](https://fly.io/pricing-update/)
- Hetzner Cloud: entry shared-vCPU plan reported between €3.79 and €4.51/month depending on source and date; prices rose on 2026-04-01 and again on 2026-06-15 per secondary sources, CX22 is reported replaced by CX23, and Hetzner's status page has carried a "limited availability of cloud instances" notice since 2026-06-26. [S] — [agentdeals: Hetzner pricing 2026](https://agentdeals.dev/hetzner-pricing-2026); [Northflank on Hetzner increases](https://northflank.com/blog/hetzner-cloud-server-price-increases); [Better Stack Hetzner review](https://betterstack.com/community/guides/web-servers/hetzner-cloud-review/)
- geckos.io: client/server UDP-like messaging over WebRTC data channels for Node; version 3 is built on `node-datachannel`, ESM only, Node 16 or later. A repository listing shows activity in January 2026. `node-datachannel` 0.32.3 was published April 2026 and is rated healthy by Snyk. [S] — [geckos.io repository](https://github.com/geckosio/geckos.io); [Snyk: node-datachannel](https://security.snyk.io/package/npm/node-datachannel)
- uWebSockets.js: actively released in the v20.x line (v20.67.0 or later referenced); installed from GitHub tags, not the npm registry. Exact latest 2026 tag not confirmed. [S] — [uWebSockets.js releases](https://github.com/uNetworking/uWebSockets.js/releases?page=3)

### Inferences
- Can a Durable Object run a 60 Hz simulation? The published limits do not forbid it: `setInterval` works but pins the object awake, the 30 s CPU budget is refilled by every incoming message (inputs arrive at 30 to 60 Hz), and a 2 to 4 player volleyball step is far below 16 ms of CPU. What it cannot do is UDP: clients reach it over WebSocket only. No source was found with measured timer jitter at 16 ms inside a Durable Object, so that needs a spike before it is trusted.
- Durable Object cost per active room, computed from the pricing page: duration 0.128 GB × 3,600 s = 460.8 GB-s per room-hour, which is $0.0058. Requests for 2 players sending 60 Hz inputs: 432,000 messages/hour ÷ 20 = 21,600 requests, which is $0.0032. About $0.009 per room-hour beyond the included amounts. The paid plan's included duration covers about 868 room-hours/month and its included requests about 46 room-hours at that input rate, so 1,000 room-hours/month is roughly $9 total. Sending inputs at 30 Hz, or batching, halves the request part.
- On the Free plan the request quota is the limit: 100,000 requests/day × 20 = 2 million inbound messages/day, about 4.6 room-hours/day for 2 players at 60 Hz (duration quota alone would allow about 28). Free is enough for signaling and for testing an authoritative room, not for running one in public.
- Comparison of the candidates on the brief's axes:

| Option | Latency model | Hobby-scale cost (late 2026) | Runs the game's own TS sim server-side | Lock-in | Status |
|---|---|---|---|---|---|
| Durable Object per room (optionally PartyServer) | Created near first player; WebSocket/TCP only | Free for signaling; about $5/month + about $0.009/room-hour authoritative | Yes (Workers runtime, no Node native modules) | Medium (DO API; PartyServer softens it) | Active, first-party |
| Colyseus self-hosted | Wherever you host; WebSocket by default | VPS price | Yes (Node) | Low (MIT, own server) | Active |
| Colyseus Cloud | Chosen region, no auto-scaling | From $15/month | Yes | Low to medium | Active |
| Node/Bun on Fly.io | Many regions, pay per machine | About $2 to $6/month per always-on small machine | Yes, any transport incl. UDP | Low (a container) | Active; prices rose in 2026 |
| Node/Bun on a Hetzner VPS | One region per server (EU/US/Singapore) | About €4 to €5/month | Yes, any transport incl. UDP | None | Active; price rises and stock limits in 2026 |
| geckos.io on a VPS | As above, UDP-like to every browser | VPS price | Yes | Low; native dependency | Maintained, small project |
| Rivet (self-host or cloud) | Actor per room, runs on own infra, Vercel or Cloudflare | Free tier reported; unverified | Yes | Low to medium (Apache-2.0) | Active, young |
| Edgegap | Container near players, per-match deploy | $0.069 per vCPU-hour, zero idle | Yes (container) | Medium | Active; built for larger games |
| Photon Realtime (JS SDK) | Photon regions, relay rooms | 20 CCU free; $95/year for 100 CCU class | No (relay with client authority; server plugins are not TypeScript) | High | Active; web is second-class |
| Playroom Kit | Managed relay, host-client model | Free/low, unverified | No | High | Active, unverified pricing |
| Multisynq | Deterministic replicated model, no server code | Unverified; token-incentivised network | Not applicable (model runs identically on every client) | High | Active, crypto-adjacent |
| Nakama / Heroic Cloud | Self-host anywhere, or managed | Self-host free; managed reportedly hundreds of dollars/month | Partly (TS runtime inside Nakama, not arbitrary Node) | Medium | Active; oversized here |
| Hathora | n/a | n/a | n/a | n/a | Shut down May 2026 |

- Liveblocks, Ably and Pusher are the wrong shape: they are TCP pub/sub services priced per message or per connection for presence/collaboration workloads, with no server-side simulation loop. Supabase's own Realtime limits show the pattern (100 to 500 messages/s per project on the lower plans), and one 60 Hz room already exceeds the free one.
- Hathora's closure after an acquisition is the lock-in lesson for this decision: a small game on a venture-funded game-hosting specialist can lose its multiplayer on 60 to 90 days' notice. Plain containers, a VPS, or a hyperscale primitive (Durable Objects) carry less of that risk.

### Gaps
- Photon's product split (Fusion and Quantum being Unity/.NET, with only Realtime offering a JavaScript SDK) is from prior knowledge; the current state of the JS/TS SDK was not verified. Paid CCU tier prices beyond the $95/year bundle were not retrieved.
- Colyseus Cloud instance sizes and regions, Rivet Cloud's real tiers, Fly.io's full price table and Hetzner's current plan names and prices could not be read from the vendor pages (unreachable from the sandbox); all are from search summaries with conflicts noted.
- Heroic Cloud, Playroom Kit and Multisynq prices are unverified. Nakama's licence and TypeScript runtime details are prior knowledge.
- Railway and Render were not researched.
- No measured data on timer precision or tick stability inside a Durable Object.

## 5. Region and latency

### Takeaway
Friends who share a room code are usually in the same country, where P2P gives the shortest path with no regions to run. A dedicated-server design needs at least one region per continent it wants to feel good on (intra-Europe is about 10 to 30 ms, transatlantic about 65 to 90 ms, Europe or US to Asia 100 to 160 ms or more), unless it uses a platform that places each room near its first player.

### Cited Findings
- Measured samples: Amsterdam to Paris about 9.9 ms; Paris to New York about 84 ms (calculated 87 ms); Paris to Singapore about 159 ms. [S] — [Scaleway](https://www.scaleway.com/en/blog/understanding-network-latency)
- Backbone figures: London to New York 63.8 ms, Amsterdam to New York 68.6 ms, Los Angeles to Tokyo about 101 ms (source page has formatting problems, lower weight). [S] — [Hats Network latency pairs](https://hatsnet.io/docs/network/latency/pairs/lon-lax-rtt.md)
- Asia to US latency is generally worse than US to Europe, for geographic and economic reasons. [S] — [Facebook Engineering: internet cartography](https://engineering.fb.com/web/internet-cartography)
- A WonderNetwork-based academic study of global RTT trends exists for per-city figures (tables not retrieved). [S] — [arXiv 2301.07788](https://ar5iv.labs.arxiv.org/html/2301.07788)
- Durable Objects are instantiated close to the first request, accept best-effort location hints across 11 areas, and do not move afterwards. [F] — [Durable Objects data location](https://developers.cloudflare.com/durable-objects/reference/data-location/)
- Cloudflare TURN homes each allocation at the data centre nearest the client by anycast, and edge-to-edge traffic can use Cloudflare's backbone when both peers relay. [F] — [Cloudflare Realtime TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)
- Vercel Functions run in a single region by default (`iad1`, US East); Pro and Enterprise can set multiple regions. [F] — [Vercel Functions limits](https://vercel.com/docs/functions/limitations)
- Fly.io prices machines per region with multipliers, cheapest in Ashburn and Secaucus. [S] — [Fly.io pricing](https://fly.io/pricing)
- Krunker exposes a server browser ordered by location and recommends picking a nearby server. [S] — [CrazyGames: Krunker](https://www.crazygames.com/game/krunker-io)

### Inferences
- These are access-network-free figures between data centres. Add each player's last mile (a few ms on fibre, 20 to 60 ms and jitter on cellular or poor Wi-Fi), so "same continent" in practice means 20 to 60 ms player to server.
- Regions needed by model: P2P needs none (the path is whatever lies between the players, plus a nearby TURN edge when relayed). A single fixed server serves one continent well; Europe plus US East plus one Asia-Pacific site is the usual minimum for "playable everywhere", three machines to keep alive. A room-near-first-player platform (Durable Objects, or per-match containers on Edgegap/Fly) gets P2P-like placement without running regions, at the price of TCP-only (Durable Objects) or orchestration work (Fly/Edgegap).
- With placement near the first player, the room creator gets the best latency and a far-away friend carries the distance, which is the same asymmetry as a player host but without the creator having zero latency.
- A mixed-continent room is bad under every model: a transatlantic pair has at least about 70 to 90 ms RTT to each other P2P, and a server in the middle of the Atlantic does not exist. This is a game-design limit (how much latency the rally timing tolerates), not something infrastructure choice removes.
- For a Vercel-hosted signaling or credential function, the default US East region only affects join time, not play.

### Gaps
- No per-city RTT table was read from a primary dataset; figures are a handful of samples.
- No data on cellular last-mile latency and jitter distributions for mobile browsers was collected.
- How well Durable Object placement tracks the first player's location in practice (versus the nearest large data centre) was not measured.

## 6. Operational concerns for a solo developer

### Takeaway
The recurring work is the same under every stack: carry a protocol/build version in the handshake and refuse mismatches (Vercel's Skew Protection is Pro-only and built for framework requests, not for peer protocols), make reconnect a normal path (iOS suspends WebRTC in the background, TURN allocations and serverless sockets get cut), and decide consciously about IP exposure, because P2P reveals each player's public IP to the others unless relay-only mode is used.

### Cited Findings

Version mismatch after a deploy
- Vercel Skew Protection is available on Pro and Enterprise only. It pins framework-managed requests to the deployment that served the page for a maximum age (default 12 hours on Pro), and does not pin full-page navigations. Supported with zero config for Next.js, SvelteKit, Qwik, Astro, Nuxt and React Router; other frameworks can read `VERCEL_SKEW_PROTECTION_ENABLED` and `VERCEL_DEPLOYMENT_ID` and attach the id themselves. Docs last updated 2026-09-16. [F] — [Vercel Skew Protection](https://vercel.com/docs/skew-protection)
- With Vercel WebSockets, after a new deployment new connections may reach the new deployment while existing connections stay on the old one until they close. [F] — [Vercel docs: WebSockets](https://vercel.com/docs/functions/websockets)

Reconnects
- Vercel WebSocket connections close at the function's maximum duration; clients must reconnect, resubscribe and reload state. [F] — [Vercel docs: WebSockets](https://vercel.com/docs/functions/websockets)
- Cloudflare TURN allocations can be disrupted by maintenance or routing changes; clients should support ICE restart. TURN credentials last at most 48 hours. [F] — [Cloudflare Realtime TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)
- iOS Safari suspends WebRTC when the screen locks or the browser is backgrounded. [S] — [Apple Developer Forums 774239](https://developer.apple.com/forums/thread/774239)
- Supabase Realtime disconnects clients when a project exceeds its message rate; supabase-js reconnects automatically. [S] — [Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits)
- A hibernated Durable Object re-runs its constructor when a message arrives, so constructors should do little work. [S] — [Durable Object lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)

IP exposure and privacy
- WebRTC ICE candidates reveal a device's local and public IP addresses to the page and, through signaling, to the remote peer. Setting `iceTransportPolicy: 'relay'` restricts gathering to TURN candidates so no host or server-reflexive addresses are shared, at the price of latency and relay cost. [S] — [Stream: WebRTC IP leaks](https://getstream.io/blog/webrtc-ip-leaks/)
- Browsers replace private LAN addresses in host candidates with mDNS `.local` names; this hides LAN addresses from page script, not the public address. [S] — [discuss-webrtc PSA on mDNS candidates](https://groups.google.com/g/discuss-webrtc/c/6stQXi72BEU?pli=1); [bloggeek.me](https://bloggeek.me/psa-mdns-and-local-ice-candidates-are-coming/)
- Relay-only settings have had leaks in specific browsers (historic Firefox bugs; a 2026 Firefox bug about WebRTC exposing the real IP while IP Protection is active). [S] — [Mozilla bug 1189030](https://bugzilla.mozilla.org/show_bug.cgi?id=1189030); [Mozilla bug 2026571](https://bugzilla.mozilla.org/show_bug.cgi?id=2026571)

Children's privacy and accounts
- The amended COPPA Rule (finalised 2025-01-16) keeps the "support for internal operations" exception: an operator that collects only a persistent identifier (such as an IP address) and no other personal information does not need verifiable parental consent. Under the amended rule that exception no longer removes the duty to give notice: operators must disclose that they collect persistent identifiers and how they ensure they are used only for internal operations. [S] — [Loeb: the amended COPPA Rule](https://www.loeb.com/en/insights/publications/2025/05/childrens-online-privacy-in-2025-the-amended-coppa-rule); [Fenwick: key changes in the final rule](https://www.fenwick.com/insights/publications/coppas-coming-of-age-key-compliance-changes-in-ftcs-final-rule); [Skadden](https://www.skadden.com/insights/publications/2025/01/ftc-finalizes-long-awaited-child-online-privacy)
- Cloudflare offers `eu`, `us` and `fedramp` jurisdictions that restrict where a Durable Object runs and stores data. [F] — [Durable Objects data location](https://developers.cloudflare.com/durable-objects/reference/data-location/)

Abuse surface and observability
- Vercel WebSocket upgrade requests pass through routing middleware, firewall rules and rate limits before the upgrade. [F] — [Vercel docs: WebSockets](https://vercel.com/docs/functions/websockets)
- Krunker's servers perform an origin check so other sites cannot connect. [S] — [community reverse-engineering gist](https://gist.github.com/hitthemoney/a5b7707417c2ba2b2f3303f35135bf3e)
- Cloudflare TURN usage appears in analytics within about 30 seconds. Durable Objects have a soft limit of 1,000 requests/s per object, after which callers get an overloaded error. [F] — [Cloudflare Realtime TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/); [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- Trystero encrypts session descriptions with AES-256-GCM before they pass through public relays and supports password-protected, seat-capped rooms. [F] — [Trystero README](https://raw.githubusercontent.com/dmotz/trystero/main/README.md)

### Inferences
- Version mismatch: every deploy to a static Vercel site gives new visitors a new bundle while a friend with an open tab still has the old one. Skew Protection does not solve a peer protocol mismatch even on Pro. The portable fix is a build id plus a protocol version constant sent in the first message of signaling and of the data channel; on mismatch show "a new version is out, reload" on the older client. With a deterministic or snapshot protocol, compare the exact build id, not a hand-maintained version, because any simulation change desynchronises. A server-authoritative stack has the same problem between client and server, plus the need to keep the old server alive for running rooms.
- Reconnect: design the session so the room outlives any one connection. Host keeps the peer's slot for N seconds; the returning client re-runs signaling with the same room code and a resume token; ICE restart is tried first. With a player host, the host's own tab going to the background on a phone freezes the simulation for everyone, which argues for pausing the rally on host visibility loss and for a clear "host left" end state (host migration is a large feature).
- IP exposure: with a room code shared between friends the other peers are people the player chose, so default direct P2P is a normal trade (it is what voice-call apps do). Any stranger matchmaking changes that: a hostile peer can read the other's public IP and flood it. The mitigation is relay-only ICE for matchmade games, which costs a few ms and stays inside the free TURN allowance at this scale; keep direct mode for private rooms. A dedicated-server or Durable Object design removes peer IP exposure completely, and the provider absorbs DDoS.
- Anonymous room codes with no accounts, no chat and no stored identifiers keep the data footprint to IP addresses in transit and in provider logs, which is the lightest position under both COPPA's internal-operations exception and European rules; it still needs a privacy notice that says IPs are processed and, in P2P mode, shared with the other players in the room. Adding accounts, display names typed by users, or chat moves the project into consent, moderation and age questions.
- Cheating: a player host is fully trusted (it runs the simulation and can alter anything), and any client can at least read all state it is sent. Among friends this is acceptable; for ranked or stranger play only a server-authoritative room removes host cheating. Keeping the simulation runnable headless in TypeScript (already a property of the codebase) is what keeps that door open.
- Observability for one person: with P2P there is no server log of a match, so the client must report its own outcomes. Minimum useful set, sent once per session to a table (Supabase) or an analytics endpoint: build id, ICE candidate type selected (host/srflx/relay), time to connect, RTT and packet-loss summary from `getStats()`, disconnect reason. That one row per session answers "what share is relayed" and "what breaks on iOS" with the project's own numbers rather than 2016 industry figures.

### Gaps
- Whether IP addresses exchanged between WebRTC peers are personal data under GDPR, and who is the controller for that disclosure, was not sourced in this session (the usual reference is the EU court's Breyer ruling on dynamic IP addresses, cited from prior knowledge only). This is not legal advice and needs a proper source.
- The amended COPPA Rule's effective and compliance dates, and its status as of November 2026, were not confirmed (2025 sources mention a possible delay).
- No source was found that documents DDoS or harassment incidents arising from P2P web games specifically.
- Host-migration patterns and their cost were not researched.

## 7. Precedents: what small web multiplayer games use

### Takeaway
The successful public .io-style games found are WebSocket to authoritative regional servers (Krunker, Shell Shockers, skribbl.io on Socket.IO), while the P2P WebRTC route is the one the web-game portals themselves now package for small titles: Poki ships an MIT P2P data-channel library with free hosted signaling and TURN, and CrazyGames standardises invite links and room data.

### Cited Findings
- Krunker uses WebSocket with msgpack-encoded packets, an origin check on connections, and a server browser ordered by location. [S] — [community reverse-engineering gist](https://gist.github.com/hitthemoney/a5b7707417c2ba2b2f3303f35135bf3e); [CrazyGames: Krunker](https://www.crazygames.com/game/krunker-io)
- Shell Shockers: a community re-implementation of the backend describes a service that lists the available WebSocket game servers; a developer write-up on its stack exists (introduction only seen). [S] — [LegacyShell](https://gh.r-mj.com/onlypuppy7/LegacyShell); [Building Shell Shockers](https://kitemetric.com/blogs/building-shell-shockers-a-web-based-multiplayer-fps)
- skribbl.io hands clients a numbered game server (for example `server3.skribbl.io:5006`) and then speaks Socket.IO. [S] — [reverse-engineering gist](https://gist.github.com/MrDiamond64/b2081f2cb4ca6d11e848edaeb5ae1814)
- Gartic Phone is described by a third-party analysis as asynchronous rounds with no real-time sync; its real stack was not confirmed. [S] — [DEV: comparing drawing game architectures](https://dev.to/adzhydra/comparing-drawing-game-architectures-skribbl-gartic-phone-and-artbitrator-36j2)
- Socket.IO is not plain WebSocket: it starts on HTTP long-polling and upgrades, adds reconnection, buffering and acknowledgements, and a plain WebSocket client cannot talk to it. [S] — [Socket.IO docs](https://socket.io/docs/v3/)
- Poki Netlib: P2P over WebRTC data channels with reliable and unreliable channels, lobbies with join-by-code and `joinOrCreate`, TURN fallback via Cloudflare, signaling and TURN hosted by Poki at no charge, MIT licence, Defold integration by a third party. [F] — [poki/netlib README](https://raw.githubusercontent.com/poki/netlib/main/README.md)
- CrazyGames: multiplayer games are expected to integrate invite links (or room data) so the portal's join and invite UI works; misuse of the invite button as a generic share button can delay or fail submission. [S] — [CrazyGames multiplayer requirements](https://docs.crazygames.com/requirements/multiplayer/); [CrazyGames SDK: game](https://docs.crazygames.com/sdk/html5-v3/game)
- Poki's SDK provides `shareableURL` and points multiplayer developers to Netlib. [S] — [Poki SDK](https://sdk.poki.com/)
- General framing from an infrastructure write-up: full game servers mostly use custom UDP/TCP, with WebSocket used in lobbies or web casual games. [S] — [epheria: internet infrastructure](https://epheria.github.io/en/posts/InternetInfra03.en)

### Inferences
- The WebSocket precedents are all many-player public lobbies with strangers, where an authoritative server is needed anyway for anti-cheat and discovery, and where TCP stalls are tolerated by design (generous interpolation, hitscan lag compensation). They show that WebSocket is good enough for fast browser action at large scale; they do not show that it is the right choice for a 2 to 4 player friends' game, where the server exists only to be the transport.
- Poki's decision to build and host a P2P data-channel stack, with TURN from Cloudflare, is the closest precedent to the earlier leaning in this project: a major portal judged P2P plus relay fallback to be the economical default for small web games, and its cost structure (free signaling, Cloudflare TURN) matches the numbers in question 2.
- If the game is ever submitted to Poki or CrazyGames, the invite flow should already be "a URL parameter that carries the room code", because both portals wrap exactly that.

### Gaps
- No authoritative source on TETR.IO's networking was found.
- No tick rates, prediction or lag-compensation details were found for Krunker or Shell Shockers.
- No survey of itch.io jam games using PeerJS or Trystero was found; the claim that they are common there is unverified.
- No named web games using Poki Netlib in production were identified.
- No postmortem from a small WebRTC P2P web game (connection success rates, iOS problems) was found.

## 8. Synthesis: three to four viable stacks, from cheapest and simplest to most robust

### Takeaway
All four stacks keep the static site on Vercel and cost between $0 and about $20 a month at hobby scale. The choice is about who runs the simulation (a player's browser, an edge object, or a server process) and which failure modes the developer prefers to own: NAT traversal and host trust for P2P, or TCP-only delivery (Durable Objects) and region upkeep (VPS) for server-authoritative.

### Cited Findings
- Supabase Realtime free tier: 200 connections, 100 messages/s, 2 million messages/month. [S] — [Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits); [Supabase Realtime pricing](https://supabase.com/docs/guides/realtime/pricing)
- Cloudflare TURN: 1,000 GB/month free then $0.05/GB; STUN free. [F] — [Cloudflare Realtime TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)
- Durable Objects: on the Free plan with 100,000 requests/day; Paid $5/month minimum with 1 million requests and 400,000 GB-s included; WebSocket messages billed 20:1; placed near the first request. [F] — [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/); [Durable Objects data location](https://developers.cloudflare.com/durable-objects/reference/data-location/)
- Vercel WebSockets exist on all plans but are instance-pinned, stateless across instances and cut at 300 s on Hobby. [F] — [Vercel docs: WebSockets](https://vercel.com/docs/functions/websockets); [Vercel Functions limits](https://vercel.com/docs/functions/limitations)
- WebTransport is Baseline from March 2026 (Safari 26.4, Firefox 114 and later), client-server only. [S] — [MDN WebTransport API](https://developer.mozilla.org/docs/Web/API/WebTransport_API)
- Fly.io smallest machine $2.19/month; Hetzner entry VPS about €4 to €5/month after 2026 increases; Colyseus Cloud from $15/month. [S] — [Fly.io pricing](https://fly.io/pricing); [agentdeals: Hetzner pricing 2026](https://agentdeals.dev/hetzner-pricing-2026); [Colyseus pricing](https://colyseus.io/pricing)
- Poki Netlib packages the P2P stack with hosted signaling and TURN. [F] — [poki/netlib README](https://raw.githubusercontent.com/poki/netlib/main/README.md)

### Inferences

Stack A: P2P with a player host, on accounts the developer already has (cheapest, least to run)
- Pieces: static client on Vercel; signaling and room presence over Supabase Realtime (channel per room code); WebRTC data channels (one unreliable unordered, one reliable); Cloudflare STUN; Cloudflare TURN with credentials minted by one small function (Vercel Function or Supabase Edge Function).
- Cost: $0/month within free tiers at the stated scale. First paid step would be Supabase Pro only if 200 concurrent signaling connections is exceeded, which closing the channel after connect avoids.
- Strengths: shortest network path for nearby friends, no regions, no game server to keep alive, nothing bills per minute of play.
- Weaknesses: 10 to 20% or more of pairs relayed and that path must be tested; host advantage and host trust; host tab backgrounding stalls everyone; peer IPs visible in direct mode; no server log of matches; connection failures are the hardest class of bug to reproduce.
- Variant A2: replace the hand-written signaling with Trystero (Supabase strategy) or Poki Netlib to get rooms and reconnection logic for free, accepting a dependency.

Stack B: the same P2P transport, with a Durable Object as the room (cheap, more control, built-in fallback)
- Pieces: as A, but the room is a hibernating Durable Object (optionally via PartyServer) that does signaling, holds the lobby, mints TURN credentials, and can relay game packets over WebSocket when ICE fails entirely or when relay-only privacy is wanted without TURN.
- Cost: $0 on Workers Free for signaling; $5/month once the relay fallback carries real traffic.
- Strengths: one small piece of server code the developer owns, placed near the first player; a universal fallback (WebSocket over 443 passes networks that block UDP and TURN); a natural home for simple matchmaking later; a migration path to stack C without changing the client's room API.
- Weaknesses: a second platform account and deploy pipeline next to Vercel and Supabase; the relayed path is TCP.

Stack C: server-authoritative room in a Durable Object (no P2P at all)
- Pieces: the TypeScript simulation runs inside a Durable Object per room at a fixed tick; clients connect by WebSocket, send inputs, receive snapshots, predict locally.
- Cost: about $5/month base plus about $0.009 per room-hour beyond the included amounts (roughly $9/month at 1,000 room-hours with 60 Hz inputs).
- Strengths: no NAT traversal, no TURN, no peer IP exposure, no host advantage or host cheating, the room survives any player's tab, rooms are placed near the first player with no regions to run, reconnect is simple.
- Weaknesses: TCP only, so loss shows up as stalls that the netcode must hide; every player now has server latency (including the one who would have been host); the simulation must run in the Workers runtime; 60 Hz timer stability in a Durable Object is unproven and needs a spike; per-room-hour billing, small as it is, is the only stack where play time costs money.

Stack D: server-authoritative Node/Bun process on a VPS or Fly machine (most robust transport, most upkeep)
- Pieces: the same TypeScript simulation in a long-running process (optionally with Colyseus for rooms and matchmaking); WebSocket as the baseline transport, with WebTransport datagrams or geckos.io (WebRTC to the server) as an unreliable channel where supported; room directory in Supabase.
- Cost: about €4 to €5/month for one Hetzner VPS or about $2 to $6/month per small Fly machine per region; Colyseus Cloud from $15/month if managed.
- Strengths: full control, real UDP-like delivery to the server, flat cost regardless of play time, one process can host hundreds of 2 to 4 player rooms, standard tooling and logs, no platform runtime limits.
- Weaknesses: one region per continent to feel good, OS and TLS upkeep, deploys must drain or version rooms, DDoS exposure of a single IP, and the developer becomes the on-call for a server.

Reading across the four
- The earlier leaning (WebRTC P2P with a player host behind a transport interface, plus small signaling) survives the re-examination as the cheapest and lowest-latency option for friends' rooms, with two corrections from current facts: use Cloudflare TURN (its free allowance makes the relay path costless) rather than a public broker with no TURN, and prefer Supabase Realtime or a Durable Object over PeerJS's public broker for signaling.
- WebTransport's arrival in Safari does not change the P2P decision (it cannot connect two browsers) but it does make stack D's unreliable channel possible without WebRTC on the server, for players on iOS 26.4 or later.
- The transport interface is what makes this a reversible decision: A can grow into B (same client, better room), and B's relay path is half of C. Keeping the simulation headless and deterministic in TypeScript is the precondition for C and D.
- Decision triggers for leaving stack A/B: public matchmaking between strangers (IP exposure, cheating), measured relay or failure rates on mobile that hurt, or a design need to remove host advantage.

### Gaps
- None of the four stacks has been measured for this game: relay share on real players' networks, WebSocket stall behaviour under loss, and Durable Object tick stability are the three numbers that would change the ranking, and all three need the project's own tests.
- Prices marked [S] above (Supabase, Fly.io, Hetzner, Colyseus) should be re-read on the live vendor pages before a choice is made.
- Operator time is the dominant real cost for a solo developer and is not captured in any of the monthly figures.
