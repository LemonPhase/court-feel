# D. On-time delivery when a guest runs ahead

A model of the link only: 600,000 commands a case (83 minutes of play at 120 commands a second). The guest's clock is ahead of the host's by `lead = base + k`. "Late": the share of commands the host did not have when it played their tick (it plays the last intent it has instead). Lateness depends on k alone, whatever the base. "Smallest k": the least whole number of ticks of k that keeps late commands under 1 in 1000.

The three links:

- Wired: jitter log-normal, median 1 ms, sigma 0.6, each packet on its own: median 1.0 ms, 95% under 2.7, 99% under 4.1, 99.9% under 6.4 ms.
- Wi-Fi: jitter log-normal, median 4 ms, sigma 1.0 (heavy tail), each packet on its own: median 4.0 ms, 95% under 20.9, 99% under 41.6, 99.9% under 88.6 ms.
- Wi-Fi with stalls: the same, and on average every 4 s the link holds everything for 20 to 80 ms: median 4.1 ms, 95% under 22.8, 99% under 49.0, 99.9% under 90.2 ms.

Loss is independent, packet by packet. A lost packet is not sent again; its commands ride on the next N packets.

## Wired, a packet every tick (120 a second)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 0.03% | 0.00% | 0.00% | 0.00% | 0.00% | 8 ms |
| 0% | 2 | 100% | 0.03% | 0.00% | 0.00% | 0.00% | 0.00% | 8 ms |
| 0% | 4 | 100% | 0.03% | 0.00% | 0.00% | 0.00% | 0.00% | 8 ms |
| 0% | 8 | 100% | 0.03% | 0.00% | 0.00% | 0.00% | 0.00% | 8 ms |
| 1% | 0 | 100% | 1.0% | 1.0% | 1.0% | 1.0% | 1.0% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 1.0% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 1% | 4 | 100% | 1.0% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 1% | 8 | 100% | 1.0% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 2% | 0 | 100% | 2.0% | 2.0% | 2.0% | 2.0% | 2.0% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 2.0% | 0.04% | 0.00% | 0.00% | 0.00% | 17 ms |
| 2% | 4 | 100% | 2.0% | 0.04% | 0.00% | 0.00% | 0.00% | 17 ms |
| 2% | 8 | 100% | 2.0% | 0.04% | 0.00% | 0.00% | 0.00% | 17 ms |
| 5% | 0 | 100% | 5.0% | 5.0% | 5.0% | 5.0% | 5.0% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 5.0% | 0.24% | 0.01% | 0.01% | 0.01% | 25 ms |
| 5% | 4 | 100% | 5.0% | 0.24% | 0.01% | 0.00% | 0.00% | 25 ms |
| 5% | 8 | 100% | 5.0% | 0.24% | 0.01% | 0.00% | 0.00% | 25 ms |

## Wi-Fi, a packet every tick (120 a second)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 24% | 7.4% | 3.4% | 1.8% | 0.58% | 92 ms |
| 0% | 2 | 100% | 24% | 1.6% | 0.06% | 0.01% | 0.00% | 25 ms |
| 0% | 4 | 100% | 24% | 1.6% | 0.06% | 0.00% | 0.00% | 25 ms |
| 0% | 8 | 100% | 24% | 1.6% | 0.06% | 0.00% | 0.00% | 25 ms |
| 1% | 0 | 100% | 25% | 8.4% | 4.3% | 2.7% | 1.6% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 25% | 1.9% | 0.09% | 0.01% | 0.00% | 25 ms |
| 1% | 4 | 100% | 25% | 1.9% | 0.09% | 0.00% | 0.00% | 25 ms |
| 1% | 8 | 100% | 25% | 1.9% | 0.09% | 0.00% | 0.00% | 25 ms |
| 2% | 0 | 100% | 26% | 9.3% | 5.3% | 3.7% | 2.6% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 26% | 2.2% | 0.12% | 0.02% | 0.00% | 33 ms |
| 2% | 4 | 100% | 26% | 2.2% | 0.12% | 0.00% | 0.00% | 33 ms |
| 2% | 8 | 100% | 26% | 2.2% | 0.12% | 0.00% | 0.00% | 33 ms |
| 5% | 0 | 100% | 28% | 12% | 8.2% | 6.7% | 5.5% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 28% | 3.1% | 0.27% | 0.07% | 0.02% | 33 ms |
| 5% | 4 | 100% | 28% | 3.1% | 0.27% | 0.02% | 0.00% | 33 ms |
| 5% | 8 | 100% | 28% | 3.1% | 0.27% | 0.02% | 0.00% | 33 ms |

## Wi-Fi with stalls, a packet every tick (120 a second)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 25% | 8.4% | 4.2% | 2.4% | 0.93% | 100 ms |
| 0% | 2 | 100% | 25% | 2.6% | 0.84% | 0.60% | 0.28% | 67 ms |
| 0% | 4 | 100% | 25% | 2.6% | 0.84% | 0.59% | 0.27% | 67 ms |
| 0% | 8 | 100% | 25% | 2.6% | 0.84% | 0.59% | 0.26% | 67 ms |
| 1% | 0 | 100% | 26% | 9.3% | 5.2% | 3.4% | 1.9% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 26% | 2.9% | 0.88% | 0.61% | 0.28% | 67 ms |
| 1% | 4 | 100% | 26% | 2.9% | 0.88% | 0.59% | 0.27% | 67 ms |
| 1% | 8 | 100% | 26% | 2.9% | 0.88% | 0.59% | 0.27% | 67 ms |
| 2% | 0 | 100% | 27% | 10% | 6.1% | 4.4% | 2.9% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 27% | 3.2% | 0.92% | 0.62% | 0.29% | 67 ms |
| 2% | 4 | 100% | 27% | 3.2% | 0.92% | 0.60% | 0.27% | 67 ms |
| 2% | 8 | 100% | 27% | 3.2% | 0.92% | 0.60% | 0.27% | 67 ms |
| 5% | 0 | 100% | 29% | 13% | 9.0% | 7.3% | 5.9% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 29% | 4.1% | 1.1% | 0.68% | 0.31% | 75 ms |
| 5% | 4 | 100% | 29% | 4.1% | 1.1% | 0.62% | 0.28% | 67 ms |
| 5% | 8 | 100% | 29% | 4.1% | 1.1% | 0.62% | 0.27% | 67 ms |

## Wired, a packet every frame (60 a second, two commands each)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 50% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 0% | 2 | 100% | 50% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 0% | 4 | 100% | 50% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 0% | 8 | 100% | 50% | 0.01% | 0.00% | 0.00% | 0.00% | 17 ms |
| 1% | 0 | 100% | 51% | 1.0% | 1.0% | 1.0% | 1.0% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 51% | 1.0% | 0.51% | 0.01% | 0.01% | 33 ms |
| 1% | 4 | 100% | 51% | 1.0% | 0.51% | 0.01% | 0.00% | 33 ms |
| 1% | 8 | 100% | 51% | 1.0% | 0.51% | 0.01% | 0.00% | 33 ms |
| 2% | 0 | 100% | 51% | 2.0% | 2.0% | 2.0% | 2.0% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 51% | 2.0% | 1.0% | 0.04% | 0.04% | 33 ms |
| 2% | 4 | 100% | 51% | 2.0% | 1.0% | 0.04% | 0.00% | 33 ms |
| 2% | 8 | 100% | 51% | 2.0% | 1.0% | 0.04% | 0.00% | 33 ms |
| 5% | 0 | 100% | 53% | 5.1% | 5.0% | 5.0% | 5.0% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 53% | 5.0% | 2.6% | 0.26% | 0.25% | none: every packet carrying a command is lost more often than that |
| 5% | 4 | 100% | 53% | 5.0% | 2.6% | 0.26% | 0.01% | 50 ms |
| 5% | 8 | 100% | 53% | 5.0% | 2.6% | 0.26% | 0.01% | 50 ms |

## Wi-Fi, a packet every frame (60 a second, two commands each)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 62% | 15% | 5.6% | 2.6% | 0.78% | 100 ms |
| 0% | 2 | 100% | 62% | 15% | 4.3% | 0.50% | 0.03% | 42 ms |
| 0% | 4 | 100% | 62% | 15% | 4.3% | 0.50% | 0.00% | 42 ms |
| 0% | 8 | 100% | 62% | 15% | 4.3% | 0.50% | 0.00% | 42 ms |
| 1% | 0 | 100% | 63% | 16% | 6.5% | 3.6% | 1.8% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 63% | 16% | 4.9% | 0.69% | 0.07% | 50 ms |
| 1% | 4 | 100% | 63% | 16% | 4.9% | 0.69% | 0.01% | 50 ms |
| 1% | 8 | 100% | 63% | 16% | 4.9% | 0.69% | 0.01% | 50 ms |
| 2% | 0 | 100% | 63% | 17% | 7.5% | 4.6% | 2.8% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 63% | 17% | 5.5% | 0.90% | 0.13% | 58 ms |
| 2% | 4 | 100% | 63% | 17% | 5.5% | 0.90% | 0.03% | 50 ms |
| 2% | 8 | 100% | 63% | 17% | 5.5% | 0.90% | 0.03% | 50 ms |
| 5% | 0 | 100% | 64% | 19% | 10% | 7.5% | 5.8% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 64% | 19% | 7.3% | 1.6% | 0.44% | none: every packet carrying a command is lost more often than that |
| 5% | 4 | 100% | 64% | 19% | 7.3% | 1.6% | 0.09% | 50 ms |
| 5% | 8 | 100% | 64% | 19% | 7.3% | 1.6% | 0.09% | 50 ms |

## Wi-Fi with stalls, a packet every frame (60 a second, two commands each)

| Loss | Repeats N | Late at k = 0 ms | Late at k = 8 ms | Late at k = 17 ms | Late at k = 25 ms | Late at k = 33 ms | Late at k = 50 ms | Smallest k for under 1 in 1000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 0 | 100% | 63% | 16% | 6.5% | 3.5% | 1.3% | 100 ms |
| 0% | 2 | 100% | 63% | 16% | 5.2% | 1.3% | 0.46% | 75 ms |
| 0% | 4 | 100% | 63% | 16% | 5.2% | 1.3% | 0.43% | 75 ms |
| 0% | 8 | 100% | 63% | 16% | 5.2% | 1.3% | 0.43% | 75 ms |
| 1% | 0 | 100% | 63% | 17% | 7.4% | 4.4% | 2.3% | none: every packet carrying a command is lost more often than that |
| 1% | 2 | 100% | 63% | 17% | 5.8% | 1.5% | 0.51% | 83 ms |
| 1% | 4 | 100% | 63% | 17% | 5.8% | 1.5% | 0.44% | 75 ms |
| 1% | 8 | 100% | 63% | 17% | 5.8% | 1.5% | 0.44% | 75 ms |
| 2% | 0 | 100% | 63% | 17% | 8.4% | 5.4% | 3.3% | none: every packet carrying a command is lost more often than that |
| 2% | 2 | 100% | 63% | 17% | 6.4% | 1.7% | 0.59% | 83 ms |
| 2% | 4 | 100% | 63% | 17% | 6.4% | 1.7% | 0.46% | 75 ms |
| 2% | 8 | 100% | 63% | 17% | 6.4% | 1.7% | 0.46% | 75 ms |
| 5% | 0 | 100% | 65% | 20% | 11% | 8.3% | 6.2% | none: every packet carrying a command is lost more often than that |
| 5% | 2 | 100% | 65% | 20% | 8.3% | 2.5% | 0.90% | none: every packet carrying a command is lost more often than that |
| 5% | 4 | 100% | 65% | 20% | 8.3% | 2.5% | 0.54% | 83 ms |
| 5% | 8 | 100% | 65% | 20% | 8.3% | 2.5% | 0.54% | 75 ms |

## The lateness of other people’s contacts: 2 x base + k

A touch the host resolves at tick T leaves at once and takes `base` (plus its own jitter, which is left out here) to reach a guest whose clock already reads T + base + k: in the guest’s timeline it is `2 x base + k` late. With the smallest k of each case, a packet every tick:

| Link | k (ms) | base 10 ms (round trip 20) | base 25 ms (round trip 50) | base 50 ms (round trip 100) | base 75 ms (round trip 150) | base 100 ms (round trip 200) |
| --- | --- | --- | --- | --- | --- | --- |
| Wired, no loss, no repeats | 8 | 28 ms | 58 ms | 108 ms | 158 ms | 208 ms |
| Wired, 1% loss, last 2 repeated | 17 | 37 ms | 67 ms | 117 ms | 167 ms | 217 ms |
| Wi-Fi, 1% loss, last 2 repeated | 25 | 45 ms | 75 ms | 125 ms | 175 ms | 225 ms |
| Wi-Fi, 2% loss, last 4 repeated | 33 | 53 ms | 83 ms | 133 ms | 183 ms | 233 ms |
| Wi-Fi, 5% loss, last 8 repeated | 33 | 53 ms | 83 ms | 133 ms | 183 ms | 233 ms |
| Wi-Fi with stalls, 2% loss, last 8 repeated | 67 | 87 ms | 117 ms | 167 ms | 217 ms | 267 ms |
