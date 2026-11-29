<!-- written by compare.mjs: do not edit by hand -->

## Engines

| folder | runtime | engine | platform |
| --- | --- | --- | --- |
| node22 | Node 22.23.5 | V8 12.4.254.21-node.57 | linux x64 |
| node18 | Node 18.20.8 | V8 10.2.154.26-node.39 | linux x64 |
| node20 | Node 20.20.2 | V8 11.3.244.8-node.38 | linux x64 |
| node24 | Node 24.22.3 | V8 13.6.233.17-node.63 | linux x64 |
| node25 | Node 25.9.0 | V8 14.1.146.11-node.25 | linux x64 |
| node26 | Node 26.13.1 | V8 14.6.202.34-node.40 | linux x64 |
| deno | Deno 2.9.6 | V8 15.0.245.2-rusty | linux x64 |
| chromium | Chromium 158.0.8127.36 (Playwright, headless) | V8 (the one in that Chromium) | Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.8127.36 Safari/537.36 |
| bun | Bun 1.4.5 | JavaScriptCore (WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5) | linux x64 |
| spidermonkey | PythonMonkey 1.5.1 | SpiderMonkey (libmozjs-157a1.so) | linux x86_64 |

## Simulation, the engine's own Math: every engine against Node 22.23.5

A tick is 1/120 s. "first ball difference" is the first tick at which any bit of the ball differs; "first other difference" the same for the athletes, the clock and the dice. "same play" means every event (touch, grade, bounce, break, call) is the same event on the same tick. Distances are the ball's, between the two engines, in millimetres.

### node18 (Node 18.20.8, V8 10.2.154.26-node.39)

| scenario | bit for bit | first ball difference | first other difference | same play | touches the same | points the same | max mm while same play | max mm at a touch while same play | max mm whole run | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rally-6v6-brains | yes | never | never | yes | 152 of 152 | yes (20) | 0 | 0 | 0 | 0 / 0 of 10 |
| rally-6v6-brains-seed7 | yes | never | never | yes | 107 of 107 | yes (12) | 0 | 0 | 0 | 0 / 0 of 7 |
| rally-idle-libero | yes | never | never | yes | 40 of 40 | yes (10) | 0 | 0 | 0 | 0 / 0 of 5 |
| rally-idle-setter | yes | never | never | yes | 24 of 24 | yes (11) | 0 | 0 | 0 | 0 / 0 of 5 |
| serve-float (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jumpFloat (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | yes | 1 of 1 | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights (12 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |
| flights-from-identical-starts (40 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 0 | 0 | 0 | 0 |
| spin-flights | 12 | 0 | 0 | 0 | 0 |

### node20 (Node 20.20.2, V8 11.3.244.8-node.38)

| scenario | bit for bit | first ball difference | first other difference | same play | touches the same | points the same | max mm while same play | max mm at a touch while same play | max mm whole run | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rally-6v6-brains | yes | never | never | yes | 152 of 152 | yes (20) | 0 | 0 | 0 | 0 / 0 of 10 |
| rally-6v6-brains-seed7 | yes | never | never | yes | 107 of 107 | yes (12) | 0 | 0 | 0 | 0 / 0 of 7 |
| rally-idle-libero | yes | never | never | yes | 40 of 40 | yes (10) | 0 | 0 | 0 | 0 / 0 of 5 |
| rally-idle-setter | yes | never | never | yes | 24 of 24 | yes (11) | 0 | 0 | 0 | 0 / 0 of 5 |
| serve-float (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jumpFloat (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | yes | 1 of 1 | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights (12 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |
| flights-from-identical-starts (40 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 0 | 0 | 0 | 0 |
| spin-flights | 12 | 0 | 0 | 0 | 0 |

### node24 (Node 24.22.3, V8 13.6.233.17-node.63)

| scenario | bit for bit | first ball difference | first other difference | same play | touches the same | points the same | max mm while same play | max mm at a touch while same play | max mm whole run | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rally-6v6-brains | yes | never | never | yes | 152 of 152 | yes (20) | 0 | 0 | 0 | 0 / 0 of 10 |
| rally-6v6-brains-seed7 | yes | never | never | yes | 107 of 107 | yes (12) | 0 | 0 | 0 | 0 / 0 of 7 |
| rally-idle-libero | yes | never | never | yes | 40 of 40 | yes (10) | 0 | 0 | 0 | 0 / 0 of 5 |
| rally-idle-setter | yes | never | never | yes | 24 of 24 | yes (11) | 0 | 0 | 0 | 0 / 0 of 5 |
| serve-float (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jumpFloat (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | yes | 1 of 1 | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights (12 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |
| flights-from-identical-starts (40 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 0 | 0 | 0 | 0 |
| spin-flights | 12 | 0 | 0 | 0 | 0 |

### node25 (Node 25.9.0, V8 14.1.146.11-node.25)

| scenario | bit for bit | first ball difference | first other difference | same play | touches the same | points the same | max mm while same play | max mm at a touch while same play | max mm whole run | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rally-6v6-brains | yes | never | never | yes | 152 of 152 | yes (20) | 0 | 0 | 0 | 0 / 0 of 10 |
| rally-6v6-brains-seed7 | yes | never | never | yes | 107 of 107 | yes (12) | 0 | 0 | 0 | 0 / 0 of 7 |
| rally-idle-libero | yes | never | never | yes | 40 of 40 | yes (10) | 0 | 0 | 0 | 0 / 0 of 5 |
| rally-idle-setter | yes | never | never | yes | 24 of 24 | yes (11) | 0 | 0 | 0 | 0 / 0 of 5 |
| serve-float (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jumpFloat (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | yes | 1 of 1 | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights (12 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |
| flights-from-identical-starts (40 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 0 | 0 | 0 | 0 |
| spin-flights | 12 | 0 | 0 | 0 | 0 |

### node26 (Node 26.13.1, V8 14.6.202.34-node.40)

| scenario | bit for bit | first ball difference | first other difference | same play | touches the same | points the same | max mm while same play | max mm at a touch while same play | max mm whole run | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rally-6v6-brains | yes | never | never | yes | 152 of 152 | yes (20) | 0 | 0 | 0 | 0 / 0 of 10 |
| rally-6v6-brains-seed7 | yes | never | never | yes | 107 of 107 | yes (12) | 0 | 0 | 0 | 0 / 0 of 7 |
| rally-idle-libero | yes | never | never | yes | 40 of 40 | yes (10) | 0 | 0 | 0 | 0 / 0 of 5 |
| rally-idle-setter | yes | never | never | yes | 24 of 24 | yes (11) | 0 | 0 | 0 | 0 / 0 of 5 |
| serve-float (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jumpFloat (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | yes | 1 of 1 | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights (12 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |
| flights-from-identical-starts (40 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 0 | 0 | 0 | 0 |
| spin-flights | 12 | 0 | 0 | 0 | 0 |

### deno (Deno 2.9.6, V8 15.0.245.2-rusty)

| scenario | bit for bit | first ball difference | first other difference | same play | touches the same | points the same | max mm while same play | max mm at a touch while same play | max mm whole run | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rally-6v6-brains | no | 4684 (39.03 s) | 569 (4.74 s) | yes | 152 of 152 | yes (20) | 2.5 | 2.4 | 2.5 | 9 / 0 of 10 |
| rally-6v6-brains-seed7 | no | 629 (5.24 s) | 631 (5.26 s) | yes | 107 of 107 | yes (12) | 0.11 | 0.030 | 0.11 | 6 / 0 of 7 |
| rally-idle-libero | no | 11695 (97.46 s) | 822 (6.85 s) | yes | 40 of 40 | yes (10) | 2.8e-12 | 2.8e-12 | 2.8e-12 | 5 / 0 of 5 |
| rally-idle-setter | no | never | 547 (4.56 s) | yes | 24 of 24 | yes (11) | 0 | 0 | 0 | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 5.8e-10 | 0 | 5.8e-10 | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 1.4e-8 | 0 | 1.4e-8 | 6 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | yes | 1 of 1 | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights (12 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |
| flights-from-identical-starts (40 launches) | no | 789 (6.58 s) | never | yes | 0 of 0 | yes (0) | 2.2e-9 | 0 | 2.2e-9 | 0 / 0 of 0 |

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 5 | 0 | 0 | 2.2e-9 |
| spin-flights | 12 | 0 | 0 | 0 | 0 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains | 4684 (39.03 s) | ticks 4538 to 4694 (1.30 s) | 1.4e-14 |
| rally-6v6-brains-seed7 | 629 (5.24 s) | ticks 515 to 653 (1.15 s) | 6.4e-10 |
| rally-idle-libero | 11695 (97.46 s) | ticks 11028 to 11819 (6.59 s) | 2.8e-12 |
| serve-float-ai-seed1 | 329 (2.74 s) | ticks 206 to 351 (1.21 s) | 5.7e-10 |
| serve-float-ai-seed3 | 397 (3.31 s) | ticks 200 to 434 (1.95 s) | 8.7e-12 |
| serve-jumpFloat-ai-seed1 | 346 (2.88 s) | ticks 223 to 348 (1.04 s) | 1.5e-10 |
| serve-jumpFloat-ai-seed3 | 330 (2.75 s) | ticks 216 to 374 (1.32 s) | 9.3e-11 |

### chromium (Chromium 158.0.8127.36 (Playwright, headless), V8 (the one in that Chromium))

| scenario | bit for bit | first ball difference | first other difference | same play | touches the same | points the same | max mm while same play | max mm at a touch while same play | max mm whole run | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rally-6v6-brains | no | 4684 (39.03 s) | 569 (4.74 s) | yes | 152 of 152 | yes (20) | 2.5 | 2.4 | 2.5 | 9 / 0 of 10 |
| rally-6v6-brains-seed7 | no | 629 (5.24 s) | 631 (5.26 s) | yes | 107 of 107 | yes (12) | 0.11 | 0.030 | 0.11 | 6 / 0 of 7 |
| rally-idle-libero | no | 11695 (97.46 s) | 822 (6.85 s) | yes | 40 of 40 | yes (10) | 2.8e-12 | 2.8e-12 | 2.8e-12 | 5 / 0 of 5 |
| rally-idle-setter | no | never | 547 (4.56 s) | yes | 24 of 24 | yes (11) | 0 | 0 | 0 | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 5.8e-10 | 0 | 5.8e-10 | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 1.4e-8 | 0 | 1.4e-8 | 6 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | yes | 1 of 1 | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights (12 launches) | yes | never | never | yes | 0 of 0 | yes (0) | 0 | 0 | 0 | 0 / 0 of 0 |
| flights-from-identical-starts (40 launches) | no | 789 (6.58 s) | never | yes | 0 of 0 | yes (0) | 2.2e-9 | 0 | 2.2e-9 | 0 / 0 of 0 |

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 5 | 0 | 0 | 2.2e-9 |
| spin-flights | 12 | 0 | 0 | 0 | 0 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains | 4684 (39.03 s) | ticks 4538 to 4694 (1.30 s) | 1.4e-14 |
| rally-6v6-brains-seed7 | 629 (5.24 s) | ticks 515 to 653 (1.15 s) | 6.4e-10 |
| rally-idle-libero | 11695 (97.46 s) | ticks 11028 to 11819 (6.59 s) | 2.8e-12 |
| serve-float-ai-seed1 | 329 (2.74 s) | ticks 206 to 351 (1.21 s) | 5.7e-10 |
| serve-float-ai-seed3 | 397 (3.31 s) | ticks 200 to 434 (1.95 s) | 8.7e-12 |
| serve-jumpFloat-ai-seed1 | 346 (2.88 s) | ticks 223 to 348 (1.04 s) | 1.5e-10 |
| serve-jumpFloat-ai-seed3 | 330 (2.75 s) | ticks 216 to 374 (1.32 s) | 9.3e-11 |

### bun (Bun 1.4.5, JavaScriptCore (WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5))

| scenario | bit for bit | first ball difference | first other difference | same play | touches the same | points the same | max mm while same play | max mm at a touch while same play | max mm whole run | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rally-6v6-brains | no | 655 (5.46 s) | 1 (0.01 s) | yes | 152 of 152 | yes (20) | 2.3 | 2.2 | 2.3 | 9 / 0 of 10 |
| rally-6v6-brains-seed7 | no | 578 (4.82 s) | 1 (0.01 s) | no: at 15641 (130.34 s) `15642 hit floor` became `15641 hit floor` | 107 of 107 | yes (12) | 23 | 0.47 | 29 | 6 / 0 of 7 |
| rally-idle-libero | no | 806 (6.72 s) | 1 (0.01 s) | yes | 40 of 40 | yes (10) | 1.9e-5 | 1.9e-5 | 1.9e-5 | 5 / 0 of 5 |
| rally-idle-setter | no | 397 (3.31 s) | 1 (0.01 s) | yes | 24 of 24 | yes (11) | 7.9e-11 | 6.7e-12 | 7.9e-11 | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 6 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 5.8e-10 | 0 | 5.8e-10 | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 6 of 6 runs | 6 of 6 runs | yes | 6 of 6 | yes (6) | 1.4e-8 | 0 | 1.4e-8 | 6 / 0 of 6 |
| serve-jump (6 serves) | 1 of 6 | 4 of 6 runs | 3 of 6 runs | yes | 6 of 6 | yes (6) | 1.8e-12 | 0 | 1.8e-12 | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | yes | 1 of 1 | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights (12 launches) | no | 365 (3.04 s) | never | yes | 0 of 0 | yes (0) | 1.8e-12 | 0 | 1.8e-12 | 0 / 0 of 0 |
| flights-from-identical-starts (40 launches) | no | 412 (3.43 s) | never | yes | 0 of 0 | yes (0) | 2.2e-9 | 0 | 2.2e-9 | 0 / 0 of 0 |

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 31 | 0 | 0 | 2.2e-9 |
| spin-flights | 12 | 7 | 0 | 0 | 1.8e-12 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains | 655 (5.46 s) | ticks 515 to 815 (2.50 s) | 1.3e-12 |
| rally-6v6-brains-seed7 | 578 (4.82 s) | ticks 515 to 653 (1.15 s) | 6.4e-10 |
| rally-idle-libero | 806 (6.72 s) | ticks 671 to 948 (2.31 s) | 1.3e-9 |
| rally-idle-setter | 397 (3.31 s) | ticks 0 to 520 (4.33 s) | 4.4e-13 |
| serve-float-ai-seed1 | 329 (2.74 s) | ticks 206 to 351 (1.21 s) | 5.7e-10 |
| serve-float-ai-seed3 | 397 (3.31 s) | ticks 200 to 434 (1.95 s) | 8.7e-12 |
| serve-float-ai-seed5 | 251 (2.09 s) | ticks 207 to 360 (1.27 s) | 4.4e-13 |
| serve-float-player-seed2 | 237 (1.98 s) | ticks 204 to 357 (1.27 s) | 0 |
| serve-float-player-seed4 | 623 (5.19 s) | ticks 605 to 633 (0.23 s) | 0 |
| serve-float-player-seed6 | 201 (1.68 s) | ticks 0 to 435 (3.63 s) | 0 |
| serve-jumpFloat-ai-seed1 | 283 (2.36 s) | ticks 223 to 348 (1.04 s) | 1.5e-10 |
| serve-jumpFloat-ai-seed3 | 216 (1.80 s) | ticks 0 to 374 (3.12 s) | 9.4e-11 |
| serve-jumpFloat-ai-seed5 | 224 (1.87 s) | ticks 0 to 352 (2.93 s) | 3.6e-12 |
| serve-jumpFloat-player-seed2 | 220 (1.83 s) | ticks 0 to 344 (2.87 s) | 2.7e-12 |
| serve-jumpFloat-player-seed4 | 635 (5.29 s) | ticks 616 to 646 (0.25 s) | 0 |
| serve-jumpFloat-player-seed6 | 561 (4.67 s) | ticks 541 to 610 (0.57 s) | 1.8e-12 |
| serve-jump-ai-seed1 | 466 (3.88 s) | ticks 446 to 541 (0.79 s) | 0 |
| serve-jump-ai-seed5 | 373 (3.11 s) | ticks 277 to 446 (1.41 s) | 0 |
| serve-jump-player-seed2 | 332 (2.77 s) | ticks 302 to 338 (0.30 s) | 0 |
| serve-jump-player-seed6 | 415 (3.46 s) | ticks 253 to 531 (2.32 s) | 2.2e-13 |

### spidermonkey (PythonMonkey 1.5.1, SpiderMonkey (libmozjs-157a1.so))

| scenario | bit for bit | first ball difference | first other difference | same play | touches the same | points the same | max mm while same play | max mm at a touch while same play | max mm whole run | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rally-6v6-brains | no | 655 (5.46 s) | 1 (0.01 s) | yes | 152 of 152 | yes (20) | 1.2 | 1.2 | 1.2 | 5 / 0 of 10 |
| rally-6v6-brains-seed7 | no | 578 (4.82 s) | 1 (0.01 s) | no: at 15641 (130.34 s) `15642 hit floor` became `15641 hit floor` | 107 of 107 | yes (12) | 23 | 0.40 | 29 | 2 / 0 of 7 |
| rally-idle-libero | no | 389 (3.24 s) | 1 (0.01 s) | yes | 40 of 40 | yes (10) | 3.4e-6 | 3.4e-6 | 3.4e-6 | 3 / 0 of 5 |
| rally-idle-setter | no | 867 (7.22 s) | 1 (0.01 s) | yes | 24 of 24 | yes (11) | 7.9e-11 | 6.7e-12 | 7.9e-11 | 4 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 5 of 6 runs | 0 of 6 runs | yes | 6 of 6 | yes (6) | 7.1e-11 | 0 | 7.1e-11 | 3 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 6 of 6 runs | 6 of 6 runs | yes | 6 of 6 | yes (6) | 1.0e-10 | 0 | 1.0e-10 | 3 / 0 of 6 |
| serve-jump (6 serves) | 0 of 6 | 5 of 6 runs | 6 of 6 runs | yes | 6 of 6 | yes (6) | 7.1e-12 | 0 | 7.1e-12 | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | yes | 1 of 1 | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights (12 launches) | no | 365 (3.04 s) | never | yes | 0 of 0 | yes (0) | 1.1e-11 | 0 | 1.1e-11 | 0 / 0 of 0 |
| flights-from-identical-starts (40 launches) | no | 412 (3.43 s) | never | yes | 0 of 0 | yes (0) | 5.4e-10 | 0 | 5.4e-10 | 0 / 0 of 0 |

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 32 | 0 | 0 | 5.4e-10 |
| spin-flights | 12 | 7 | 0 | 1.1e-11 | 1.1e-11 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains | 655 (5.46 s) | ticks 515 to 815 (2.50 s) | 1.3e-12 |
| rally-6v6-brains-seed7 | 578 (4.82 s) | ticks 515 to 653 (1.15 s) | 0 |
| rally-idle-libero | 389 (3.24 s) | ticks 0 to 511 (4.26 s) | 4.4e-13 |
| rally-idle-setter | 867 (7.22 s) | ticks 677 to 883 (1.72 s) | 1.2e-13 |
| serve-float-ai-seed1 | 596 (4.97 s) | ticks 579 to 605 (0.22 s) | 1.4e-14 |
| serve-float-ai-seed3 | 397 (3.31 s) | ticks 200 to 434 (1.95 s) | 8.7e-12 |
| serve-float-ai-seed5 | 251 (2.09 s) | ticks 207 to 360 (1.27 s) | 4.4e-13 |
| serve-float-player-seed2 | 237 (1.98 s) | ticks 204 to 357 (1.27 s) | 0 |
| serve-float-player-seed4 | 202 (1.68 s) | ticks 0 to 360 (3.00 s) | 4.0e-12 |
| serve-jumpFloat-ai-seed1 | 283 (2.36 s) | ticks 223 to 348 (1.04 s) | 2.2e-13 |
| serve-jumpFloat-ai-seed3 | 216 (1.80 s) | ticks 0 to 374 (3.12 s) | 9.4e-11 |
| serve-jumpFloat-ai-seed5 | 224 (1.87 s) | ticks 0 to 352 (2.93 s) | 3.6e-12 |
| serve-jumpFloat-player-seed2 | 220 (1.83 s) | ticks 0 to 344 (2.87 s) | 2.7e-12 |
| serve-jumpFloat-player-seed4 | 635 (5.29 s) | ticks 616 to 646 (0.25 s) | 0 |
| serve-jumpFloat-player-seed6 | 561 (4.67 s) | ticks 541 to 610 (0.57 s) | 1.8e-12 |
| serve-jump-ai-seed1 | 466 (3.88 s) | ticks 446 to 541 (0.79 s) | 0 |
| serve-jump-ai-seed3 | 523 (4.36 s) | ticks 403 to 534 (1.09 s) | 0 |
| serve-jump-ai-seed5 | 373 (3.11 s) | ticks 277 to 446 (1.41 s) | 0 |
| serve-jump-player-seed2 | 332 (2.77 s) | ticks 302 to 338 (0.30 s) | 0 |
| serve-jump-player-seed6 | 253 (2.11 s) | ticks 0 to 414 (3.45 s) | 3.7e-12 |

## Raw functions, the engine's own Math: a million arguments each, against Node 22.23.5

Each cell: `same` when every one of the million answers has the same 64 bits, otherwise the share of answers that differ (and how many of those differ by more than one unit in the last place, judged from the last four bits).

| function | arguments | node18 | node20 | node24 | node25 | node26 | deno | chromium | bun | spidermonkey |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `a*b + c/d (control)` | each in -30..30 | same | same | same | same | same | same | same | same | same |
| `acos` | -1..1 | same | same | same | same | same | 7.66 % | 7.66 % | 7.64 % | same |
| `asin` | -1..1 | same | same | same | same | same | 5.99 % | 5.99 % | 5.96 % | same |
| `atan2` | y, x in -20..20 | same | same | same | same | same | 17.8 % | 17.8 % | 17.8 % | same |
| `cos` | angle in -2π..2π | same | same | same | same | same | 3.35 % | 3.35 % | 3.31 % | 0.904 % |
| `cosh` | -5..5 | same | same | same | same | same | 8.17 % (109 by more than 1) | 8.17 % (109 by more than 1) | 8.16 % (110 by more than 1) | same |
| `exp` | -10..2 (damping: -rate*dt) | same | same | same | same | same | 9.81 % | 9.81 % | 9.81 % | same |
| `hypot (2 args)` | each in -30..30 | same | same | same | same | same | same | same | 35.6 % (1836 by more than 1) | 37.2 % (3833 by more than 1) |
| `hypot (3 args)` | each in -30..30 | same | same | same | same | same | same | same | 4.53 % (11039 by more than 1) | 6.94 % (14606 by more than 1) |
| `log` | 0..100 | same | same | same | same | same | 3.38 % | 3.38 % | 3.38 % | same |
| `pow` | base 0..20, exponent -2..4 | same | same | 9.84 % | 9.84 % | 9.84 % | 9.84 % | 9.84 % | 9.84 % | 9.84 % |
| `pow(x, 3)` | base 0..1 (the easing curves) | same | same | 9.92 % | 9.92 % | 9.92 % | 9.92 % | 9.92 % | 27.5 % (28 by more than 1) | 27.5 % (28 by more than 1) |
| `sin` | angle in -2π..2π | same | same | same | same | same | 3.38 % | 3.38 % | 3.35 % | 0.932 % |
| `sin (float hash)` | seed*127.1 + k*311.7 + 0.5, seed in 0..1000, k in 0..97: the float serve's draw | same | same | same | same | same | 3.34 % | 3.34 % | 3.30 % | 0.927 % |
| `sinh` | -5..5 | same | same | same | same | same | 8.85 % (5088 by more than 1) | 8.85 % (5088 by more than 1) | 0.104 % (73 by more than 1) | same |
| `sqrt` | 0..1000 | same | same | same | same | same | same | same | same | same |
| `tan` | -1.5..1.5 | same | same | same | same | same | 3.85 % | 3.85 % | 3.85 % | same |
