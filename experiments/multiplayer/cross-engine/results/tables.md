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
| chromium | Chromium 158.0.8127.36 (Playwright, headless) | V8 15.8.62.31 | Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.8127.36 Safari/537.36 |
| bun | Bun 1.4.5 | JavaScriptCore (WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5) | linux x64 |
| spidermonkey | PythonMonkey 1.5.1 | SpiderMonkey (libmozjs-157a1.so) | linux x86_64 |

## Simulation, the engine's own Math

A tick is 1/120 s. "first ball difference" is the first tick at which any bit of the ball differs; "first other difference" the same for the athletes, the clock and the dice. An event is a touch (who, what, the grade), a call, a bounce or net touch, or a float breaking. Distances are the ball's, between the two engines, in millimetres, and are taken up to the first touch or call that is not the same one on the same tick (the whole run when there is none). A rally is on from its serve to the call that ends it; after the call the ball is dead and rolls about until the next serve.

### Overview

| engine | against | scenarios bit for bit the same | Mini Rally runs (of 12) with a touch or call on another tick | Mini Rally runs that became another rally (other touches, other points) | touches the same on the same tick | max mm at a touch, until then | max mm while a rally is on, until then | identical starts: max mm over a 3 s flight, bounces included | floats: draws differ / a break flips |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| node18 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| node20 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| node24 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| node25 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| node26 | node22 | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| deno | node22 | 8 of 33 | 0 | 0 | 1626 of 1626 | 2.4 | 2.5 | 2.5e-9 | 96 / 0 of 102 |
| chromium | node22 | 8 of 33 | 0 | 0 | 1626 of 1626 | 2.4 | 2.5 | 2.5e-9 | 96 / 0 of 102 |
| bun | node22 | 2 of 33 | 1 | 1 | 1531 of 1626 | 11 | 12 | 2.5e-9 | 93 / 0 of 98 |
| spidermonkey | node22 | 1 of 33 | 2 | 1 | 1530 of 1626 | 13 | 13 | 3.6e-12 | 53 / 0 of 98 |
| deno | chromium | all | 0 | 0 | 1626 of 1626 | 0 | 0 | 0 | 0 / 0 of 102 |
| bun | chromium | 3 of 33 | 1 | 1 | 1531 of 1626 | 11 | 12 | 3.6e-12 | 10 / 0 of 98 |
| spidermonkey | chromium | 1 of 33 | 2 | 1 | 1530 of 1626 | 13 | 13 | 2.5e-9 | 91 / 0 of 98 |
| spidermonkey | bun | 1 of 33 | 1 | 0 | 1635 of 1636 | 3.4 | 3.4 | 2.5e-9 | 95 / 0 of 103 |

### node18 (Node 18.20.8, V8 10.2.154.26-node.39) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1626 touches, 247 points, 102 floats.

### node20 (Node 20.20.2, V8 11.3.244.8-node.38) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1626 touches, 247 points, 102 floats.

### node24 (Node 24.22.3, V8 13.6.233.17-node.63) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1626 touches, 247 points, 102 floats.

### node25 (Node 25.9.0, V8 14.1.146.11-node.25) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1626 touches, 247 points, 102 floats.

### node26 (Node 26.13.1, V8 14.6.202.34-node.40) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1626 touches, 247 points, 102 floats.

### deno (Deno 2.9.6, V8 15.0.245.2-rusty) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 12045 (100.38 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 2.5e-9 at 12240 (102.00 s), after `12169 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 3881 (32.34 s) | 699 (5.83 s) | never | 153 of 153 | yes | yes (21) | 2.4 | 2.5 | 2.5 at 5799 (48.33 s), after `5652 ai SH#1 set ai` | 6 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 2731 (22.76 s) | 569 (4.74 s) | never | 166 of 166 | yes | yes (19) | 1.4e-5 | 1.2e-4 | 2.3e-4 at 34891 (290.76 s), after `34769 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 4684 (39.03 s) | 569 (4.74 s) | never | 152 of 152 | yes | yes (20) | 2.4 | 2.5 | 2.5 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 9 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 1108 (9.23 s) | 968 (8.07 s) | never | 157 of 157 | yes | yes (19) | 0.13 | 0.13 | 0.13 at 15221 (126.84 s), after `15092 contact OHA#10 tip Good` | 5 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1461 (12.18 s) | 690 (5.75 s) | never | 140 of 140 | yes | yes (22) | 0.027 | 0.028 | 0.028 at 18268 (152.23 s), after `18129 ai SA#6 set ai` | 5 / 0 of 5 |
| rally-6v6-brains-seed5 | no | 2347 (19.56 s) | 702 (5.85 s) | never | 168 of 168 | yes | yes (20) | 1.9e-4 | 1.9e-4 | 3.9e-4 at 14491 (120.76 s), after `14451 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 6382 (53.18 s) | 671 (5.59 s) | never | 146 of 146 | yes | yes (22) | 0.0015 | 0.023 | 0.13 at 19813 (165.11 s), after `19780 hit floor` | 9 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 629 (5.24 s) | 631 (5.26 s) | never | 176 of 176 | yes | yes (21) | 0.21 | 0.21 | 0.21 at 29986 (249.88 s), after `29879 ai SA#6 set ai` | 9 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 512 (4.27 s) | 565 (4.71 s) | never | 138 of 138 | yes | yes (22) | 0.0027 | 0.0028 | 0.0046 at 29474 (245.62 s), after `29445 hit floor` | 6 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 4290 (35.75 s) | 690 (5.75 s) | never | 147 of 147 | yes | yes (21) | 0.037 | 0.037 | 0.037 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 7 / 0 of 8 |
| rally-idle-libero | no | 11695 (97.46 s) | 822 (6.85 s) | never | 40 of 40 | yes | yes (10) | 2.8e-12 | 2.8e-12 | 2.8e-12 at 11794 (98.28 s), after `11695 contact OHA#10 serve Early jump` | 5 / 0 of 5 |
| rally-idle-setter | no | never | 547 (4.56 s) | never | 24 of 24 | yes | yes (11) | 0 | 0 | 0 | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 5.8e-10 | 5.8e-10 at 349 (2.91 s), after `328 break break 1 L` | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 2.3e-10 | 1.4e-8 at 720 (6.00 s), after `589 hit floor` | 6 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights | yes | never | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 0 | 0 / 0 of 0 |

Within a rally, the ball's distance between the two engines at the 1st touch (the serve), the 2nd, the 3rd... over every rally of the Mini Rally runs, up to the first touch or call that is not the same one on the same tick:

| touch of the rally | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rallies that got this far | 235 | 229 | 210 | 208 | 149 | 90 | 84 | 77 | 64 | 52 | 47 | 32 | 26 | 23 | 20 | 15 | 14 | 9 | 5 | 5 | 3 | 3 | 3 | 2 | 2 |
| median mm | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2.8e-14 | 4.4e-13 | 8.9e-13 | 5.5e-12 | 1.1e-11 | 1.1e-11 | 3.4e-11 | 3.3e-11 | 9.8e-5 | 2.3e-4 | 0.030 | 0.0063 | 0.0030 | 5.3e-4 | 0.0021 |
| max mm | 1.1e-6 | 8.5e-7 | 1.3e-7 | 9.5e-6 | 1.4e-4 | 0.0021 | 0.21 | 0.096 | 2.4 | 0.35 | 0.016 | 0.0010 | 0.0093 | 0.019 | 2.4 | 2.2 | 0.0019 | 0.019 | 0.017 | 0.099 | 0.13 | 0.082 | 0.030 | 5.3e-4 | 0.0021 |

From one touch of a rally to the next (313 pairs of touches where the ball was apart at both): the distance is multiplied by 1.0 at the median, by 2.0 on (geometric) average, and by 111 or more at one touch in ten.

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 1 | 0 | 2.0e-10 | 2.5e-9 |
| spin-flights | 12 | 0 | 0 | 0 | 0 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains-seed1 | 3881 (32.34 s) | ticks 3875 to 3916 (0.34 s) | 2.9e-12 |
| rally-6v6-brains-seed2 | 2731 (22.76 s) | ticks 2725 to 2770 (0.38 s) | 4.0e-12 |
| rally-6v6-brains-seed2024 | 4684 (39.03 s) | ticks 4538 to 4694 (1.30 s) | 1.4e-14 |
| rally-6v6-brains-seed3 | 1108 (9.23 s) | ticks 946 to 1160 (1.78 s) | 0 |
| rally-6v6-brains-seed4 | 1461 (12.18 s) | ticks 1310 to 1665 (2.96 s) | 5.0e-7 |
| rally-6v6-brains-seed5 | 2347 (19.56 s) | ticks 2342 to 2423 (0.68 s) | 6.9e-12 |
| rally-6v6-brains-seed6 | 6382 (53.18 s) | ticks 6096 to 6548 (3.77 s) | 1.7e-13 |
| rally-6v6-brains-seed7 | 629 (5.24 s) | ticks 515 to 653 (1.15 s) | 6.4e-10 |
| rally-6v6-brains-seed8 | 512 (4.27 s) | ticks 0 to 651 (5.42 s) | 1.1e-12 |
| rally-6v6-brains-seed9 | 4290 (35.75 s) | ticks 4158 to 4450 (2.43 s) | 2.2e-13 |
| rally-idle-libero | 11695 (97.46 s) | ticks 11028 to 11819 (6.59 s) | 2.8e-12 |
| serve-float-ai-seed1 | 329 (2.74 s) | ticks 206 to 351 (1.21 s) | 5.7e-10 |
| serve-float-ai-seed3 | 397 (3.31 s) | ticks 200 to 434 (1.95 s) | 8.7e-12 |
| serve-jumpFloat-ai-seed1 | 346 (2.88 s) | ticks 223 to 348 (1.04 s) | 1.5e-10 |
| serve-jumpFloat-ai-seed3 | 330 (2.75 s) | ticks 216 to 374 (1.32 s) | 9.3e-11 |

### chromium (Chromium 158.0.8127.36 (Playwright, headless), V8 15.8.62.31) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 12045 (100.38 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 2.5e-9 at 12240 (102.00 s), after `12169 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 3881 (32.34 s) | 699 (5.83 s) | never | 153 of 153 | yes | yes (21) | 2.4 | 2.5 | 2.5 at 5799 (48.33 s), after `5652 ai SH#1 set ai` | 6 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 2731 (22.76 s) | 569 (4.74 s) | never | 166 of 166 | yes | yes (19) | 1.4e-5 | 1.2e-4 | 2.3e-4 at 34891 (290.76 s), after `34769 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 4684 (39.03 s) | 569 (4.74 s) | never | 152 of 152 | yes | yes (20) | 2.4 | 2.5 | 2.5 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 9 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 1108 (9.23 s) | 968 (8.07 s) | never | 157 of 157 | yes | yes (19) | 0.13 | 0.13 | 0.13 at 15221 (126.84 s), after `15092 contact OHA#10 tip Good` | 5 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1461 (12.18 s) | 690 (5.75 s) | never | 140 of 140 | yes | yes (22) | 0.027 | 0.028 | 0.028 at 18268 (152.23 s), after `18129 ai SA#6 set ai` | 5 / 0 of 5 |
| rally-6v6-brains-seed5 | no | 2347 (19.56 s) | 702 (5.85 s) | never | 168 of 168 | yes | yes (20) | 1.9e-4 | 1.9e-4 | 3.9e-4 at 14491 (120.76 s), after `14451 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 6382 (53.18 s) | 671 (5.59 s) | never | 146 of 146 | yes | yes (22) | 0.0015 | 0.023 | 0.13 at 19813 (165.11 s), after `19780 hit floor` | 9 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 629 (5.24 s) | 631 (5.26 s) | never | 176 of 176 | yes | yes (21) | 0.21 | 0.21 | 0.21 at 29986 (249.88 s), after `29879 ai SA#6 set ai` | 9 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 512 (4.27 s) | 565 (4.71 s) | never | 138 of 138 | yes | yes (22) | 0.0027 | 0.0028 | 0.0046 at 29474 (245.62 s), after `29445 hit floor` | 6 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 4290 (35.75 s) | 690 (5.75 s) | never | 147 of 147 | yes | yes (21) | 0.037 | 0.037 | 0.037 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 7 / 0 of 8 |
| rally-idle-libero | no | 11695 (97.46 s) | 822 (6.85 s) | never | 40 of 40 | yes | yes (10) | 2.8e-12 | 2.8e-12 | 2.8e-12 at 11794 (98.28 s), after `11695 contact OHA#10 serve Early jump` | 5 / 0 of 5 |
| rally-idle-setter | no | never | 547 (4.56 s) | never | 24 of 24 | yes | yes (11) | 0 | 0 | 0 | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 5.8e-10 | 5.8e-10 at 349 (2.91 s), after `328 break break 1 L` | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 2 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 2.3e-10 | 1.4e-8 at 720 (6.00 s), after `589 hit floor` | 6 / 0 of 6 |
| serve-jump (6 serves) | yes | 0 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 0 | 0 | 0 / 0 of 0 |
| spin-flights | yes | never | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 0 | 0 / 0 of 0 |

Within a rally, the ball's distance between the two engines at the 1st touch (the serve), the 2nd, the 3rd... over every rally of the Mini Rally runs, up to the first touch or call that is not the same one on the same tick:

| touch of the rally | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rallies that got this far | 235 | 229 | 210 | 208 | 149 | 90 | 84 | 77 | 64 | 52 | 47 | 32 | 26 | 23 | 20 | 15 | 14 | 9 | 5 | 5 | 3 | 3 | 3 | 2 | 2 |
| median mm | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 2.8e-14 | 4.4e-13 | 8.9e-13 | 5.5e-12 | 1.1e-11 | 1.1e-11 | 3.4e-11 | 3.3e-11 | 9.8e-5 | 2.3e-4 | 0.030 | 0.0063 | 0.0030 | 5.3e-4 | 0.0021 |
| max mm | 1.1e-6 | 8.5e-7 | 1.3e-7 | 9.5e-6 | 1.4e-4 | 0.0021 | 0.21 | 0.096 | 2.4 | 0.35 | 0.016 | 0.0010 | 0.0093 | 0.019 | 2.4 | 2.2 | 0.0019 | 0.019 | 0.017 | 0.099 | 0.13 | 0.082 | 0.030 | 5.3e-4 | 0.0021 |

From one touch of a rally to the next (313 pairs of touches where the ball was apart at both): the distance is multiplied by 1.0 at the median, by 2.0 on (geometric) average, and by 111 or more at one touch in ten.

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 1 | 0 | 2.0e-10 | 2.5e-9 |
| spin-flights | 12 | 0 | 0 | 0 | 0 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains-seed1 | 3881 (32.34 s) | ticks 3875 to 3916 (0.34 s) | 2.9e-12 |
| rally-6v6-brains-seed2 | 2731 (22.76 s) | ticks 2725 to 2770 (0.38 s) | 4.0e-12 |
| rally-6v6-brains-seed2024 | 4684 (39.03 s) | ticks 4538 to 4694 (1.30 s) | 1.4e-14 |
| rally-6v6-brains-seed3 | 1108 (9.23 s) | ticks 946 to 1160 (1.78 s) | 0 |
| rally-6v6-brains-seed4 | 1461 (12.18 s) | ticks 1310 to 1665 (2.96 s) | 5.0e-7 |
| rally-6v6-brains-seed5 | 2347 (19.56 s) | ticks 2342 to 2423 (0.68 s) | 6.9e-12 |
| rally-6v6-brains-seed6 | 6382 (53.18 s) | ticks 6096 to 6548 (3.77 s) | 1.7e-13 |
| rally-6v6-brains-seed7 | 629 (5.24 s) | ticks 515 to 653 (1.15 s) | 6.4e-10 |
| rally-6v6-brains-seed8 | 512 (4.27 s) | ticks 0 to 651 (5.42 s) | 1.1e-12 |
| rally-6v6-brains-seed9 | 4290 (35.75 s) | ticks 4158 to 4450 (2.43 s) | 2.2e-13 |
| rally-idle-libero | 11695 (97.46 s) | ticks 11028 to 11819 (6.59 s) | 2.8e-12 |
| serve-float-ai-seed1 | 329 (2.74 s) | ticks 206 to 351 (1.21 s) | 5.7e-10 |
| serve-float-ai-seed3 | 397 (3.31 s) | ticks 200 to 434 (1.95 s) | 8.7e-12 |
| serve-jumpFloat-ai-seed1 | 346 (2.88 s) | ticks 223 to 348 (1.04 s) | 1.5e-10 |
| serve-jumpFloat-ai-seed3 | 330 (2.75 s) | ticks 216 to 374 (1.32 s) | 9.3e-11 |

### bun (Bun 1.4.5, JavaScriptCore (WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5)) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 565 (4.71 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 2.5e-9 at 12240 (102.00 s), after `12169 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 655 (5.46 s) | 1 (0.01 s) | never | 153 of 153 | yes | yes (21) | 2.4 | 2.4 | 2.4 at 5799 (48.33 s), after `5652 ai SH#1 set ai` | 6 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 519 (4.33 s) | 1 (0.01 s) | never | 166 of 166 | yes | yes (19) | 0.053 | 0.17 | 0.34 at 34891 (290.76 s), after `34769 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 655 (5.46 s) | 1 (0.01 s) | never | 152 of 152 | yes | yes (20) | 2.2 | 2.3 | 2.3 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 9 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 654 (5.45 s) | 1 (0.01 s) | never | 157 of 157 | yes | yes (19) | 0.18 | 0.18 | 0.48 at 26262 (218.85 s), after `26219 hit board` | 5 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1310 (10.92 s) | 1 (0.01 s) | at 11150 (92.92 s): `11151 ai SA#6 set ai` became `11150 ai SA#6 set ai` | 45 of 140 | NO | NO (-1,1,-1,-1,1,-1,-1,1,-1,-1,1,1,-1,1,1,-1,-1,1,-1,1,-1,-1 → -1,1,-1,-1,1,-1,-1,-1,-1,1,-1,1,1,1,-1,-1,-1,-1,1,1,1,-1) | 11 | 12 | 12 at 11022 (91.85 s), after `10996 contact MBH#2 block Perfect` | 1 / 0 of 1 |
| rally-6v6-brains-seed5 | no | 1218 (10.15 s) | 1 (0.01 s) | never | 168 of 168 | yes | yes (20) | 0.62 | 3.5 | 34 at 3100 (25.83 s), after `3062 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 743 (6.19 s) | 1 (0.01 s) | never | 146 of 146 | yes | yes (22) | 0.017 | 0.094 | 0.53 at 19813 (165.11 s), after `19780 hit floor` | 9 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 578 (4.82 s) | 1 (0.01 s) | never | 176 of 176 | yes | yes (21) | 1.4 | 4.0 | 29 at 15767 (131.39 s), after `15755 hit floor` | 9 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 395 (3.29 s) | 1 (0.01 s) | never | 138 of 138 | yes | yes (22) | 0.0063 | 0.40 | 1.2 at 22316 (185.97 s), after `22313 hit floor` | 6 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 918 (7.65 s) | 1 (0.01 s) | never | 147 of 147 | yes | yes (21) | 0.033 | 0.033 | 0.033 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 8 / 0 of 8 |
| rally-idle-libero | no | 806 (6.72 s) | 1 (0.01 s) | never | 40 of 40 | yes | yes (10) | 1.9e-5 | 1.9e-5 | 1.9e-5 at 10824 (90.20 s), after `10736 outcome in side:1 winner:-1` | 5 / 0 of 5 |
| rally-idle-setter | no | 397 (3.31 s) | 1 (0.01 s) | never | 24 of 24 | yes | yes (11) | 6.7e-12 | 7.1e-12 | 7.9e-11 at 6222 (51.85 s), after `6191 hit floor` | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 6 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 5.8e-10 | 5.8e-10 at 349 (2.91 s), after `328 break break 1 L` | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 6 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 2.3e-10 | 1.4e-8 at 720 (6.00 s), after `589 hit floor` | 6 / 0 of 6 |
| serve-jump (6 serves) | 1 of 6 | 4 of 6 runs | 3 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 0 | 1.8e-12 at 574 (4.78 s), after `542 hit floor` | 0 / 0 of 0 |
| spin-flights | no | 365 (3.04 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 1.8e-12 at 882 (7.35 s), after `804 hit floor` | 0 / 0 of 0 |

Within a rally, the ball's distance between the two engines at the 1st touch (the serve), the 2nd, the 3rd... over every rally of the Mini Rally runs, up to the first touch or call that is not the same one on the same tick:

| touch of the rally | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rallies that got this far | 219 | 213 | 196 | 194 | 137 | 85 | 80 | 73 | 61 | 51 | 46 | 31 | 25 | 23 | 19 | 14 | 13 | 9 | 5 | 5 | 3 | 3 | 3 | 2 | 2 |
| median mm | 0 | 1.7e-13 | 1.6e-12 | 1.4e-12 | 2.1e-12 | 1.7e-11 | 7.2e-11 | 7.4e-11 | 3.6e-10 | 4.3e-9 | 2.9e-8 | 1.2e-7 | 4.2e-7 | 4.4e-5 | 2.4e-5 | 1.6e-6 | 9.9e-6 | 8.2e-8 | 1.2e-5 | 0.0036 | 0.18 | 0.096 | 0.0043 | 0.0087 | 0.018 |
| max mm | 4.9e-5 | 1.6e-4 | 4.6e-5 | 0.0034 | 0.0026 | 0.0028 | 0.11 | 0.045 | 2.4 | 1.4 | 0.27 | 0.37 | 0.64 | 11 | 2.2 | 2.0 | 0.62 | 0.53 | 0.0097 | 0.14 | 0.47 | 0.11 | 0.46 | 0.0087 | 0.018 |

From one touch of a rally to the next (850 pairs of touches where the ball was apart at both): the distance is multiplied by 1.0 at the median, by 2.8 on (geometric) average, and by 111 or more at one touch in ten.

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 24 | 0 | 2.0e-10 | 2.5e-9 |
| spin-flights | 12 | 7 | 0 | 0 | 1.8e-12 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains-seed1 | 655 (5.46 s) | ticks 0 to 759 (6.33 s) | 0 |
| rally-6v6-brains-seed2 | 519 (4.33 s) | ticks 0 to 659 (5.49 s) | 3.6e-12 |
| rally-6v6-brains-seed2024 | 655 (5.46 s) | ticks 515 to 815 (2.50 s) | 1.3e-12 |
| rally-6v6-brains-seed3 | 654 (5.45 s) | ticks 0 to 756 (6.30 s) | 4.0e-12 |
| rally-6v6-brains-seed4 | 1310 (10.92 s) | ticks 1104 to 1460 (2.97 s) | 9.3e-13 |
| rally-6v6-brains-seed5 | 1218 (10.15 s) | ticks 1070 to 1374 (2.53 s) | 1.0e-11 |
| rally-6v6-brains-seed6 | 743 (6.19 s) | ticks 648 to 915 (2.23 s) | 4.6e-12 |
| rally-6v6-brains-seed7 | 578 (4.82 s) | ticks 515 to 653 (1.15 s) | 6.4e-10 |
| rally-6v6-brains-seed8 | 395 (3.29 s) | ticks 0 to 511 (4.26 s) | 2.0e-12 |
| rally-6v6-brains-seed9 | 918 (7.65 s) | ticks 751 to 1036 (2.38 s) | 2.7e-9 |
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

### spidermonkey (PythonMonkey 1.5.1, SpiderMonkey (libmozjs-157a1.so)) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 565 (4.71 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 3.6e-12 at 7871 (65.59 s), after `7753 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 655 (5.46 s) | 1 (0.01 s) | never | 153 of 153 | yes | yes (21) | 1.5 | 1.6 | 1.6 at 5799 (48.33 s), after `5652 ai SH#1 set ai` | 2 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 519 (4.33 s) | 1 (0.01 s) | never | 166 of 166 | yes | yes (19) | 0.14 | 0.46 | 0.91 at 34891 (290.76 s), after `34769 hit floor` | 7 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 655 (5.46 s) | 1 (0.01 s) | never | 152 of 152 | yes | yes (20) | 1.2 | 1.2 | 1.2 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 5 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 946 (7.88 s) | 1 (0.01 s) | never | 157 of 157 | yes | yes (19) | 3.2 | 3.2 | 3.8 at 15583 (129.86 s), after `15453 outcome in side:-1 winner:1` | 2 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1310 (10.92 s) | 1 (0.01 s) | at 11150 (92.92 s): `11151 ai SA#6 set ai` became `11150 ai SA#6 set ai` | 45 of 140 | NO | NO (-1,1,-1,-1,1,-1,-1,1,-1,-1,1,1,-1,1,1,-1,-1,1,-1,1,-1,-1 → -1,1,-1,-1,1,-1,-1,-1,-1,1,-1,1,1,1,-1,-1,-1,-1,1,1,1,-1) | 13 | 13 | 13 at 11022 (91.85 s), after `10996 contact MBH#2 block Perfect` | 0 / 0 of 1 |
| rally-6v6-brains-seed5 | no | 739 (6.16 s) | 1 (0.01 s) | never | 168 of 168 | yes | yes (20) | 0.77 | 4.4 | 42 at 3100 (25.83 s), after `3062 hit floor` | 3 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 743 (6.19 s) | 1 (0.01 s) | never | 146 of 146 | yes | yes (22) | 0.017 | 0.076 | 0.43 at 19813 (165.11 s), after `19780 hit floor` | 7 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 578 (4.82 s) | 1 (0.01 s) | at 25578 (213.15 s): `25579 ai SH#0 set ai` became `25578 ai SH#0 set ai` | 175 of 176 | yes | yes (21) | 0.40 | 6.6 | 29 at 15767 (131.39 s), after `15755 hit floor` | 5 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 395 (3.29 s) | 1 (0.01 s) | never | 138 of 138 | yes | yes (22) | 0.0022 | 0.0059 | 0.020 at 18564 (154.70 s), after `18535 hit floor` | 4 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 918 (7.65 s) | 1 (0.01 s) | never | 147 of 147 | yes | yes (21) | 0.028 | 0.028 | 0.028 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 5 / 0 of 8 |
| rally-idle-libero | no | 389 (3.24 s) | 1 (0.01 s) | never | 40 of 40 | yes | yes (10) | 3.4e-6 | 3.4e-6 | 3.4e-6 at 10824 (90.20 s), after `10736 outcome in side:1 winner:-1` | 3 / 0 of 5 |
| rally-idle-setter | no | 867 (7.22 s) | 1 (0.01 s) | never | 24 of 24 | yes | yes (11) | 6.7e-12 | 7.1e-12 | 7.9e-11 at 6222 (51.85 s), after `6191 hit floor` | 4 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 5 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 8.7e-12 | 7.1e-11 at 720 (6.00 s), after `672 hit floor` | 3 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 6 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 1.0e-10 | 1.0e-10 at 352 (2.93 s), after `329 break break 1 L` | 3 / 0 of 6 |
| serve-jump (6 serves) | 0 of 6 | 5 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 3.7e-12 | 7.1e-12 at 529 (4.41 s), after `415 outcome out side:-1 winner:-1` | 0 / 0 of 0 |
| spin-flights | no | 365 (3.04 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 1.1e-11 at 1683 (14.03 s), after `1357 hit floor` | 0 / 0 of 0 |

Within a rally, the ball's distance between the two engines at the 1st touch (the serve), the 2nd, the 3rd... over every rally of the Mini Rally runs, up to the first touch or call that is not the same one on the same tick:

| touch of the rally | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rallies that got this far | 213 | 207 | 189 | 187 | 131 | 82 | 77 | 70 | 58 | 49 | 44 | 30 | 25 | 23 | 19 | 14 | 13 | 9 | 5 | 5 | 3 | 3 | 3 | 2 | 2 |
| median mm | 0 | 2.2e-13 | 1.8e-12 | 1.8e-12 | 2.7e-12 | 2.2e-11 | 7.3e-11 | 1.2e-10 | 1.9e-10 | 9.0e-10 | 1.1e-8 | 7.3e-8 | 1.2e-6 | 5.6e-5 | 3.6e-5 | 4.2e-6 | 2.8e-6 | 6.8e-8 | 6.7e-6 | 0.0011 | 0.40 | 0.083 | 0.39 | 0.0076 | 0.015 |
| max mm | 6.2e-5 | 2.6e-4 | 2.2e-6 | 1.8e-4 | 3.3e-4 | 0.0019 | 0.073 | 0.029 | 1.5 | 0.23 | 0.14 | 0.42 | 0.71 | 13 | 1.2 | 1.1 | 0.77 | 0.67 | 0.019 | 2.5 | 3.2 | 2.1 | 2.5 | 0.0076 | 0.015 |

From one touch of a rally to the next (859 pairs of touches where the ball was apart at both): the distance is multiplied by 1.0 at the median, by 2.8 on (geometric) average, and by 111 or more at one touch in ten.

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 28 | 0 | 1.8e-12 | 3.6e-12 |
| spin-flights | 12 | 7 | 0 | 1.1e-11 | 1.1e-11 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains-seed1 | 655 (5.46 s) | ticks 0 to 759 (6.33 s) | 0 |
| rally-6v6-brains-seed2 | 519 (4.33 s) | ticks 0 to 659 (5.49 s) | 3.6e-12 |
| rally-6v6-brains-seed2024 | 655 (5.46 s) | ticks 515 to 815 (2.50 s) | 1.3e-12 |
| rally-6v6-brains-seed3 | 946 (7.88 s) | ticks 757 to 1107 (2.92 s) | 8.9e-13 |
| rally-6v6-brains-seed4 | 1310 (10.92 s) | ticks 1104 to 1460 (2.97 s) | 9.3e-13 |
| rally-6v6-brains-seed5 | 739 (6.16 s) | ticks 650 to 907 (2.14 s) | 1.8e-12 |
| rally-6v6-brains-seed6 | 743 (6.19 s) | ticks 648 to 915 (2.23 s) | 4.6e-12 |
| rally-6v6-brains-seed7 | 578 (4.82 s) | ticks 515 to 653 (1.15 s) | 0 |
| rally-6v6-brains-seed8 | 395 (3.29 s) | ticks 0 to 511 (4.26 s) | 4.4e-13 |
| rally-6v6-brains-seed9 | 918 (7.65 s) | ticks 751 to 1036 (2.38 s) | 5.9e-9 |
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

### deno (Deno 2.9.6, V8 15.0.245.2-rusty) against chromium (Chromium 158.0.8127.36 (Playwright, headless), V8 15.8.62.31)

Bit for bit the same in every scenario: 422640 ticks, 1626 touches, 247 points, 102 floats.

### bun (Bun 1.4.5, JavaScriptCore (WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5)) against chromium (Chromium 158.0.8127.36 (Playwright, headless), V8 15.8.62.31)

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 565 (4.71 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 3.6e-12 at 5613 (46.77 s), after `5564 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 655 (5.46 s) | 1 (0.01 s) | never | 153 of 153 | yes | yes (21) | 0.099 | 0.10 | 0.10 at 5485 (45.71 s), after `5433 contact OPPH#3 block Perfect` | 0 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 519 (4.33 s) | 1 (0.01 s) | never | 166 of 166 | yes | yes (19) | 0.053 | 0.17 | 0.34 at 34891 (290.76 s), after `34769 hit floor` | 1 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 655 (5.46 s) | 1 (0.01 s) | never | 152 of 152 | yes | yes (20) | 0.21 | 0.21 | 0.21 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 0 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 654 (5.45 s) | 1 (0.01 s) | never | 157 of 157 | yes | yes (19) | 0.051 | 0.19 | 0.56 at 26262 (218.85 s), after `26219 hit board` | 0 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1310 (10.92 s) | 1 (0.01 s) | at 11150 (92.92 s): `11151 ai SA#6 set ai` became `11150 ai SA#6 set ai` | 45 of 140 | NO | NO (-1,1,-1,-1,1,-1,-1,1,-1,-1,1,1,-1,1,1,-1,-1,1,-1,1,-1,-1 → -1,1,-1,-1,1,-1,-1,-1,-1,1,-1,1,1,1,-1,-1,-1,-1,1,1,1,-1) | 11 | 12 | 12 at 11022 (91.85 s), after `10996 contact MBH#2 block Perfect` | 0 / 0 of 1 |
| rally-6v6-brains-seed5 | no | 1218 (10.15 s) | 1 (0.01 s) | never | 168 of 168 | yes | yes (20) | 0.62 | 3.5 | 34 at 3100 (25.83 s), after `3062 hit floor` | 0 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 743 (6.19 s) | 1 (0.01 s) | never | 146 of 146 | yes | yes (22) | 0.017 | 0.12 | 0.66 at 19813 (165.11 s), after `19780 hit floor` | 2 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 578 (4.82 s) | 1 (0.01 s) | never | 176 of 176 | yes | yes (21) | 1.3 | 4.0 | 29 at 15767 (131.39 s), after `15755 hit floor` | 1 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 395 (3.29 s) | 1 (0.01 s) | never | 138 of 138 | yes | yes (22) | 0.0063 | 0.40 | 1.2 at 22316 (185.97 s), after `22313 hit floor` | 1 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 918 (7.65 s) | 1 (0.01 s) | never | 147 of 147 | yes | yes (21) | 0.0043 | 0.0043 | 0.0043 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 3 / 0 of 8 |
| rally-idle-libero | no | 806 (6.72 s) | 1 (0.01 s) | never | 40 of 40 | yes | yes (10) | 1.9e-5 | 1.9e-5 | 1.9e-5 at 10824 (90.20 s), after `10736 outcome in side:1 winner:-1` | 0 / 0 of 5 |
| rally-idle-setter | no | 397 (3.31 s) | 1 (0.01 s) | never | 24 of 24 | yes | yes (11) | 6.7e-12 | 7.1e-12 | 7.9e-11 at 6222 (51.85 s), after `6191 hit floor` | 0 / 0 of 5 |
| serve-float (6 serves) | 1 of 6 | 5 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 4.4e-13 | 1.8e-12 at 589 (4.91 s), after `564 hit floor` | 1 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 6 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 3.6e-12 | 3.7e-12 at 437 (3.64 s), after `353 outcome in side:-1 winner:1` | 1 / 0 of 6 |
| serve-jump (6 serves) | 1 of 6 | 4 of 6 runs | 3 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 0 | 1.8e-12 at 574 (4.78 s), after `542 hit floor` | 0 / 0 of 0 |
| spin-flights | no | 365 (3.04 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 1.8e-12 at 882 (7.35 s), after `804 hit floor` | 0 / 0 of 0 |

Within a rally, the ball's distance between the two engines at the 1st touch (the serve), the 2nd, the 3rd... over every rally of the Mini Rally runs, up to the first touch or call that is not the same one on the same tick:

| touch of the rally | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rallies that got this far | 219 | 213 | 196 | 194 | 137 | 85 | 80 | 73 | 61 | 51 | 46 | 31 | 25 | 23 | 19 | 14 | 13 | 9 | 5 | 5 | 3 | 3 | 3 | 2 | 2 |
| median mm | 0 | 3.6e-14 | 1.3e-12 | 1.3e-12 | 1.8e-12 | 1.5e-11 | 7.4e-11 | 6.7e-11 | 1.4e-10 | 8.9e-10 | 2.9e-8 | 1.2e-7 | 4.2e-7 | 4.4e-5 | 3.4e-5 | 1.6e-6 | 1.5e-5 | 8.2e-8 | 8.6e-5 | 0.0034 | 0.051 | 0.033 | 0.0012 | 0.0082 | 0.017 |
| max mm | 4.9e-5 | 1.6e-4 | 4.6e-5 | 0.0034 | 0.0026 | 0.0025 | 0.11 | 0.052 | 0.057 | 1.3 | 0.26 | 0.37 | 0.64 | 11 | 0.21 | 0.19 | 0.62 | 0.53 | 0.027 | 0.039 | 0.44 | 0.090 | 0.43 | 0.0082 | 0.017 |

From one touch of a rally to the next (835 pairs of touches where the ball was apart at both): the distance is multiplied by 1.0 at the median, by 2.9 on (geometric) average, and by 111 or more at one touch in ten.

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 24 | 0 | 0 | 3.6e-12 |
| spin-flights | 12 | 7 | 0 | 0 | 1.8e-12 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains-seed1 | 655 (5.46 s) | ticks 0 to 759 (6.33 s) | 0 |
| rally-6v6-brains-seed2 | 519 (4.33 s) | ticks 0 to 659 (5.49 s) | 3.6e-12 |
| rally-6v6-brains-seed2024 | 655 (5.46 s) | ticks 515 to 815 (2.50 s) | 1.3e-12 |
| rally-6v6-brains-seed3 | 654 (5.45 s) | ticks 0 to 756 (6.30 s) | 4.0e-12 |
| rally-6v6-brains-seed4 | 1310 (10.92 s) | ticks 1104 to 1460 (2.97 s) | 9.3e-13 |
| rally-6v6-brains-seed5 | 1218 (10.15 s) | ticks 1070 to 1374 (2.53 s) | 1.0e-11 |
| rally-6v6-brains-seed6 | 743 (6.19 s) | ticks 648 to 915 (2.23 s) | 4.6e-12 |
| rally-6v6-brains-seed7 | 578 (4.82 s) | ticks 515 to 653 (1.15 s) | 0 |
| rally-6v6-brains-seed8 | 395 (3.29 s) | ticks 0 to 511 (4.26 s) | 2.0e-12 |
| rally-6v6-brains-seed9 | 918 (7.65 s) | ticks 751 to 1036 (2.38 s) | 2.7e-9 |
| rally-idle-libero | 806 (6.72 s) | ticks 671 to 948 (2.31 s) | 1.3e-9 |
| rally-idle-setter | 397 (3.31 s) | ticks 0 to 520 (4.33 s) | 4.4e-13 |
| serve-float-ai-seed1 | 596 (4.97 s) | ticks 579 to 605 (0.22 s) | 0 |
| serve-float-ai-seed5 | 251 (2.09 s) | ticks 207 to 360 (1.27 s) | 4.4e-13 |
| serve-float-player-seed2 | 237 (1.98 s) | ticks 204 to 357 (1.27 s) | 0 |
| serve-float-player-seed4 | 623 (5.19 s) | ticks 605 to 633 (0.23 s) | 0 |
| serve-float-player-seed6 | 201 (1.68 s) | ticks 0 to 435 (3.63 s) | 0 |
| serve-jumpFloat-ai-seed1 | 283 (2.36 s) | ticks 223 to 348 (1.04 s) | 2.2e-13 |
| serve-jumpFloat-ai-seed3 | 216 (1.80 s) | ticks 0 to 374 (3.12 s) | 1.6e-12 |
| serve-jumpFloat-ai-seed5 | 224 (1.87 s) | ticks 0 to 352 (2.93 s) | 3.6e-12 |
| serve-jumpFloat-player-seed2 | 220 (1.83 s) | ticks 0 to 344 (2.87 s) | 2.7e-12 |
| serve-jumpFloat-player-seed4 | 635 (5.29 s) | ticks 616 to 646 (0.25 s) | 0 |
| serve-jumpFloat-player-seed6 | 561 (4.67 s) | ticks 541 to 610 (0.57 s) | 1.8e-12 |
| serve-jump-ai-seed1 | 466 (3.88 s) | ticks 446 to 541 (0.79 s) | 0 |
| serve-jump-ai-seed5 | 373 (3.11 s) | ticks 277 to 446 (1.41 s) | 0 |
| serve-jump-player-seed2 | 332 (2.77 s) | ticks 302 to 338 (0.30 s) | 0 |
| serve-jump-player-seed6 | 415 (3.46 s) | ticks 253 to 531 (2.32 s) | 2.2e-13 |

### spidermonkey (PythonMonkey 1.5.1, SpiderMonkey (libmozjs-157a1.so)) against chromium (Chromium 158.0.8127.36 (Playwright, headless), V8 15.8.62.31)

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 565 (4.71 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 2.5e-9 at 12240 (102.00 s), after `12169 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 655 (5.46 s) | 1 (0.01 s) | never | 153 of 153 | yes | yes (21) | 0.86 | 0.88 | 0.88 at 5799 (48.33 s), after `5652 ai SH#1 set ai` | 5 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 519 (4.33 s) | 1 (0.01 s) | never | 166 of 166 | yes | yes (19) | 0.14 | 0.46 | 0.91 at 34891 (290.76 s), after `34769 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 655 (5.46 s) | 1 (0.01 s) | never | 152 of 152 | yes | yes (20) | 1.2 | 1.3 | 1.3 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 8 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 946 (7.88 s) | 1 (0.01 s) | never | 157 of 157 | yes | yes (19) | 3.3 | 3.4 | 3.8 at 15583 (129.86 s), after `15453 outcome in side:-1 winner:1` | 5 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1310 (10.92 s) | 1 (0.01 s) | at 11150 (92.92 s): `11151 ai SA#6 set ai` became `11150 ai SA#6 set ai` | 45 of 140 | NO | NO (-1,1,-1,-1,1,-1,-1,1,-1,-1,1,1,-1,1,1,-1,-1,1,-1,1,-1,-1 → -1,1,-1,-1,1,-1,-1,-1,-1,1,-1,1,1,1,-1,-1,-1,-1,1,1,1,-1) | 13 | 13 | 13 at 11022 (91.85 s), after `10996 contact MBH#2 block Perfect` | 1 / 0 of 1 |
| rally-6v6-brains-seed5 | no | 739 (6.16 s) | 1 (0.01 s) | never | 168 of 168 | yes | yes (20) | 0.77 | 4.4 | 42 at 3100 (25.83 s), after `3062 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 743 (6.19 s) | 1 (0.01 s) | never | 146 of 146 | yes | yes (22) | 0.017 | 0.099 | 0.55 at 19813 (165.11 s), after `19780 hit floor` | 10 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 578 (4.82 s) | 1 (0.01 s) | at 25578 (213.15 s): `25579 ai SH#0 set ai` became `25578 ai SH#0 set ai` | 175 of 176 | yes | yes (21) | 0.37 | 6.6 | 29 at 15767 (131.39 s), after `15755 hit floor` | 9 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 395 (3.29 s) | 1 (0.01 s) | never | 138 of 138 | yes | yes (22) | 5.1e-4 | 0.0059 | 0.020 at 18564 (154.70 s), after `18535 hit floor` | 6 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 918 (7.65 s) | 1 (0.01 s) | never | 147 of 147 | yes | yes (21) | 0.0091 | 0.0091 | 0.0091 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 7 / 0 of 8 |
| rally-idle-libero | no | 389 (3.24 s) | 1 (0.01 s) | never | 40 of 40 | yes | yes (10) | 3.4e-6 | 3.4e-6 | 3.4e-6 at 10824 (90.20 s), after `10736 outcome in side:1 winner:-1` | 5 / 0 of 5 |
| rally-idle-setter | no | 867 (7.22 s) | 1 (0.01 s) | never | 24 of 24 | yes | yes (11) | 6.7e-12 | 7.1e-12 | 7.9e-11 at 6222 (51.85 s), after `6191 hit floor` | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 5 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 5.8e-10 | 5.8e-10 at 349 (2.91 s), after `328 break break 1 L` | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 6 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 2.3e-10 | 1.4e-8 at 720 (6.00 s), after `589 hit floor` | 6 / 0 of 6 |
| serve-jump (6 serves) | 0 of 6 | 5 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 3.7e-12 | 7.1e-12 at 529 (4.41 s), after `415 outcome out side:-1 winner:-1` | 0 / 0 of 0 |
| spin-flights | no | 365 (3.04 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 1.1e-11 at 1683 (14.03 s), after `1357 hit floor` | 0 / 0 of 0 |

Within a rally, the ball's distance between the two engines at the 1st touch (the serve), the 2nd, the 3rd... over every rally of the Mini Rally runs, up to the first touch or call that is not the same one on the same tick:

| touch of the rally | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rallies that got this far | 213 | 207 | 189 | 187 | 131 | 82 | 77 | 70 | 58 | 49 | 44 | 30 | 25 | 23 | 19 | 14 | 13 | 9 | 5 | 5 | 3 | 3 | 3 | 2 | 2 |
| median mm | 0 | 4.4e-13 | 1.8e-12 | 1.8e-12 | 2.8e-12 | 2.2e-11 | 7.4e-11 | 1.2e-10 | 1.9e-10 | 8.9e-10 | 1.3e-8 | 7.3e-8 | 1.3e-6 | 1.7e-4 | 8.6e-5 | 4.4e-6 | 1.0e-5 | 6.8e-8 | 1.0e-4 | 0.0029 | 0.37 | 0.077 | 0.36 | 0.0071 | 0.014 |
| max mm | 6.2e-5 | 2.6e-4 | 2.2e-6 | 1.8e-4 | 3.8e-4 | 0.0021 | 0.083 | 0.019 | 0.86 | 0.14 | 0.14 | 0.42 | 0.71 | 13 | 1.2 | 1.1 | 0.77 | 0.67 | 0.019 | 2.6 | 3.3 | 2.1 | 2.5 | 0.0071 | 0.014 |

From one touch of a rally to the next (859 pairs of touches where the ball was apart at both): the distance is multiplied by 1.0 at the median, by 2.8 on (geometric) average, and by 111 or more at one touch in ten.

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 28 | 0 | 2.0e-10 | 2.5e-9 |
| spin-flights | 12 | 7 | 0 | 1.1e-11 | 1.1e-11 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains-seed1 | 655 (5.46 s) | ticks 0 to 759 (6.33 s) | 0 |
| rally-6v6-brains-seed2 | 519 (4.33 s) | ticks 0 to 659 (5.49 s) | 3.6e-12 |
| rally-6v6-brains-seed2024 | 655 (5.46 s) | ticks 515 to 815 (2.50 s) | 1.3e-12 |
| rally-6v6-brains-seed3 | 946 (7.88 s) | ticks 757 to 1107 (2.92 s) | 8.9e-13 |
| rally-6v6-brains-seed4 | 1310 (10.92 s) | ticks 1104 to 1460 (2.97 s) | 9.3e-13 |
| rally-6v6-brains-seed5 | 739 (6.16 s) | ticks 650 to 907 (2.14 s) | 1.8e-12 |
| rally-6v6-brains-seed6 | 743 (6.19 s) | ticks 648 to 915 (2.23 s) | 4.6e-12 |
| rally-6v6-brains-seed7 | 578 (4.82 s) | ticks 515 to 653 (1.15 s) | 6.4e-10 |
| rally-6v6-brains-seed8 | 395 (3.29 s) | ticks 0 to 511 (4.26 s) | 4.4e-13 |
| rally-6v6-brains-seed9 | 918 (7.65 s) | ticks 751 to 1036 (2.38 s) | 5.9e-9 |
| rally-idle-libero | 389 (3.24 s) | ticks 0 to 511 (4.26 s) | 4.4e-13 |
| rally-idle-setter | 867 (7.22 s) | ticks 677 to 883 (1.72 s) | 1.2e-13 |
| serve-float-ai-seed1 | 329 (2.74 s) | ticks 206 to 351 (1.21 s) | 5.7e-10 |
| serve-float-ai-seed3 | 435 (3.63 s) | ticks 200 to 578 (3.15 s) | 0 |
| serve-float-ai-seed5 | 251 (2.09 s) | ticks 207 to 360 (1.27 s) | 4.4e-13 |
| serve-float-player-seed2 | 237 (1.98 s) | ticks 204 to 357 (1.27 s) | 0 |
| serve-float-player-seed4 | 202 (1.68 s) | ticks 0 to 360 (3.00 s) | 4.0e-12 |
| serve-jumpFloat-ai-seed1 | 283 (2.36 s) | ticks 223 to 348 (1.04 s) | 1.5e-10 |
| serve-jumpFloat-ai-seed3 | 216 (1.80 s) | ticks 0 to 374 (3.12 s) | 1.6e-12 |
| serve-jumpFloat-ai-seed5 | 224 (1.87 s) | ticks 0 to 352 (2.93 s) | 3.6e-12 |
| serve-jumpFloat-player-seed2 | 220 (1.83 s) | ticks 0 to 344 (2.87 s) | 2.7e-12 |
| serve-jumpFloat-player-seed4 | 635 (5.29 s) | ticks 616 to 646 (0.25 s) | 0 |
| serve-jumpFloat-player-seed6 | 561 (4.67 s) | ticks 541 to 610 (0.57 s) | 1.8e-12 |
| serve-jump-ai-seed1 | 466 (3.88 s) | ticks 446 to 541 (0.79 s) | 0 |
| serve-jump-ai-seed3 | 523 (4.36 s) | ticks 403 to 534 (1.09 s) | 0 |
| serve-jump-ai-seed5 | 373 (3.11 s) | ticks 277 to 446 (1.41 s) | 0 |
| serve-jump-player-seed2 | 332 (2.77 s) | ticks 302 to 338 (0.30 s) | 0 |
| serve-jump-player-seed6 | 253 (2.11 s) | ticks 0 to 414 (3.45 s) | 3.7e-12 |

### spidermonkey (PythonMonkey 1.5.1, SpiderMonkey (libmozjs-157a1.so)) against bun (Bun 1.4.5, JavaScriptCore (WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5))

| scenario | bit for bit | first ball difference | first other difference | first touch or call that is not the same one on the same tick | touches on the same tick | same touches, grades and calls in the same order to the end | points the same | max mm at a touch, until then | max mm while a rally is on, until then | max mm at any tick (a dead ball too), until then | floats: draws differ / a break flips, of floats with the same seed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | no | 1121 (9.34 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 2.5e-9 at 12240 (102.00 s), after `12169 hit floor` | 0 / 0 of 0 |
| free-ball-spin-two-seats | yes | never | never | never | 1 of 1 | yes | yes (1) | 0 | 0 | 0 | 0 / 0 of 0 |
| rally-6v6-brains-seed1 | no | 1320 (11.00 s) | 1 (0.01 s) | never | 153 of 153 | yes | yes (21) | 0.80 | 0.82 | 0.82 at 5799 (48.33 s), after `5652 ai SH#1 set ai` | 5 / 0 of 6 |
| rally-6v6-brains-seed2 | no | 1033 (8.61 s) | 1 (0.01 s) | never | 166 of 166 | yes | yes (19) | 0.088 | 0.28 | 0.57 at 34891 (290.76 s), after `34769 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed2024 | no | 1227 (10.22 s) | 1 (0.01 s) | never | 152 of 152 | yes | yes (20) | 1.0 | 1.0 | 1.0 at 29274 (243.95 s), after `29139 ai SA#6 set ai` | 8 / 0 of 10 |
| rally-6v6-brains-seed3 | no | 654 (5.45 s) | 1 (0.01 s) | never | 157 of 157 | yes | yes (19) | 3.4 | 3.4 | 3.8 at 15583 (129.86 s), after `15453 outcome in side:-1 winner:1` | 5 / 0 of 5 |
| rally-6v6-brains-seed4 | no | 1461 (12.18 s) | 1 (0.01 s) | never | 150 of 150 | yes | yes (22) | 1.4 | 1.4 | 1.4 at 11022 (91.85 s), after `10996 contact MBH#2 block Perfect` | 5 / 0 of 6 |
| rally-6v6-brains-seed5 | no | 739 (6.16 s) | 1 (0.01 s) | never | 168 of 168 | yes | yes (20) | 0.23 | 0.90 | 8.6 at 3100 (25.83 s), after `3062 hit floor` | 9 / 0 of 9 |
| rally-6v6-brains-seed6 | no | 1995 (16.63 s) | 1 (0.01 s) | never | 146 of 146 | yes | yes (22) | 0.0012 | 0.018 | 0.10 at 19813 (165.11 s), after `19780 hit floor` | 10 / 0 of 11 |
| rally-6v6-brains-seed7 | no | 629 (5.24 s) | 1 (0.01 s) | at 25578 (213.15 s): `25579 ai SH#0 set ai` became `25578 ai SH#0 set ai` | 175 of 176 | yes | yes (21) | 0.076 | 2.6 | 10 at 24773 (206.44 s), after `24771 hit floor` | 9 / 0 of 11 |
| rally-6v6-brains-seed8 | no | 395 (3.29 s) | 1 (0.01 s) | never | 138 of 138 | yes | yes (22) | 0.0063 | 0.40 | 1.2 at 22316 (185.97 s), after `22313 hit floor` | 6 / 0 of 6 |
| rally-6v6-brains-seed9 | no | 918 (7.65 s) | 1 (0.01 s) | never | 147 of 147 | yes | yes (21) | 0.0048 | 0.0049 | 0.0049 at 4600 (38.33 s), after `4451 ai SA#6 set ai` | 7 / 0 of 8 |
| rally-idle-libero | no | 389 (3.24 s) | 1 (0.01 s) | never | 40 of 40 | yes | yes (10) | 1.6e-5 | 1.6e-5 | 1.6e-5 at 10824 (90.20 s), after `10736 outcome in side:1 winner:-1` | 5 / 0 of 5 |
| rally-idle-setter | no | 397 (3.31 s) | 1 (0.01 s) | never | 24 of 24 | yes | yes (11) | 3.3e-12 | 3.4e-12 | 2.9e-11 at 7532 (62.77 s), after `7529 hit floor` | 5 / 0 of 5 |
| serve-float (6 serves) | 0 of 6 | 5 of 6 runs | 0 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 5.8e-10 | 5.8e-10 at 349 (2.91 s), after `328 break break 1 L` | 6 / 0 of 6 |
| serve-jumpFloat (6 serves) | 0 of 6 | 4 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 2.3e-10 | 1.4e-8 at 720 (6.00 s), after `589 hit floor` | 6 / 0 of 6 |
| serve-jump (6 serves) | 0 of 6 | 3 of 6 runs | 6 of 6 runs | never | 6 of 6 | yes | yes (6) | 0 | 3.7e-12 | 7.1e-12 at 583 (4.86 s), after `532 hit floor` | 0 / 0 of 0 |
| spin-flights | no | 1441 (12.01 s) | never | never | 0 of 0 | yes | yes (0) | 0 | no rally | 1.1e-11 at 1683 (14.03 s), after `1357 hit floor` | 0 / 0 of 0 |

Within a rally, the ball's distance between the two engines at the 1st touch (the serve), the 2nd, the 3rd... over every rally of the Mini Rally runs, up to the first touch or call that is not the same one on the same tick:

| touch of the rally | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rallies that got this far | 228 | 222 | 203 | 201 | 140 | 89 | 83 | 74 | 61 | 52 | 46 | 32 | 27 | 25 | 21 | 16 | 15 | 10 | 5 | 5 | 3 | 3 | 3 | 2 | 2 |
| median mm | 0 | 0 | 4.4e-13 | 1.0e-12 | 8.9e-13 | 3.6e-12 | 2.2e-11 | 3.8e-11 | 9.8e-11 | 2.0e-9 | 6.7e-9 | 5.7e-9 | 1.8e-7 | 1.3e-5 | 1.3e-5 | 3.7e-6 | 1.4e-5 | 2.4e-8 | 1.5e-5 | 5.0e-4 | 0.065 | 0.013 | 0.064 | 0.0011 | 0.0044 |
| max mm | 1.2e-5 | 1.0e-4 | 8.2e-7 | 1.1e-4 | 7.4e-4 | 0.0047 | 0.18 | 0.046 | 0.80 | 0.11 | 0.088 | 0.23 | 0.19 | 1.4 | 1.3 | 0.95 | 0.16 | 0.14 | 0.020 | 2.6 | 3.4 | 2.2 | 2.5 | 0.0011 | 0.0044 |

From one touch of a rally to the next (748 pairs of touches where the ball was apart at both): the distance is multiplied by 1.0 at the median, by 2.8 on (geometric) average, and by 126 or more at one touch in ten.

| separate launches | launches | differ at all | first bounce on another tick | max mm before the first bounce or net touch | max mm in the whole 3 to 4 s, bounces included |
| --- | --- | --- | --- | --- | --- |
| flights-from-identical-starts | 40 | 11 | 0 | 2.0e-10 | 2.5e-9 |
| spin-flights | 12 | 4 | 0 | 1.1e-11 | 1.1e-11 |

The flight in which the ball first differed, per run (from the event before it to the tick before the next event):

| scenario | first ball difference | flight | mm apart at its end |
| --- | --- | --- | --- |
| rally-6v6-brains-seed1 | 1320 (11.00 s) | ticks 1153 to 1456 (2.52 s) | 3.4e-8 |
| rally-6v6-brains-seed2 | 1033 (8.61 s) | ticks 1005 to 1150 (1.21 s) | 0 |
| rally-6v6-brains-seed2024 | 1227 (10.22 s) | ticks 1216 to 1234 (0.15 s) | 0 |
| rally-6v6-brains-seed3 | 654 (5.45 s) | ticks 0 to 756 (6.30 s) | 4.0e-12 |
| rally-6v6-brains-seed4 | 1461 (12.18 s) | ticks 1310 to 1665 (2.96 s) | 3.0e-6 |
| rally-6v6-brains-seed5 | 739 (6.16 s) | ticks 650 to 907 (2.14 s) | 1.8e-12 |
| rally-6v6-brains-seed6 | 1995 (16.63 s) | ticks 1944 to 2077 (1.11 s) | 0 |
| rally-6v6-brains-seed7 | 629 (5.24 s) | ticks 515 to 653 (1.15 s) | 6.4e-10 |
| rally-6v6-brains-seed8 | 395 (3.29 s) | ticks 0 to 511 (4.26 s) | 2.2e-12 |
| rally-6v6-brains-seed9 | 918 (7.65 s) | ticks 751 to 1036 (2.38 s) | 3.2e-9 |
| rally-idle-libero | 389 (3.24 s) | ticks 0 to 511 (4.26 s) | 4.4e-13 |
| rally-idle-setter | 397 (3.31 s) | ticks 0 to 520 (4.33 s) | 4.4e-13 |
| serve-float-ai-seed1 | 329 (2.74 s) | ticks 206 to 351 (1.21 s) | 5.7e-10 |
| serve-float-ai-seed3 | 435 (3.63 s) | ticks 200 to 578 (3.15 s) | 0 |
| serve-float-ai-seed5 | 298 (2.48 s) | ticks 207 to 360 (1.27 s) | 0 |
| serve-float-player-seed4 | 202 (1.68 s) | ticks 0 to 360 (3.00 s) | 4.0e-12 |
| serve-float-player-seed6 | 201 (1.68 s) | ticks 0 to 435 (3.63 s) | 0 |
| serve-jumpFloat-ai-seed1 | 346 (2.88 s) | ticks 223 to 348 (1.04 s) | 1.5e-10 |
| serve-jumpFloat-ai-seed3 | 558 (4.65 s) | ticks 486 to 558 (0.60 s) | 0 |
| serve-jumpFloat-ai-seed5 | 267 (2.23 s) | ticks 224 to 352 (1.07 s) | 0 |
| serve-jumpFloat-player-seed4 | 635 (5.29 s) | ticks 616 to 646 (0.25 s) | 0 |
| serve-jump-ai-seed3 | 523 (4.36 s) | ticks 403 to 534 (1.09 s) | 0 |
| serve-jump-ai-seed5 | 542 (4.52 s) | ticks 466 to 589 (1.02 s) | 1.8e-12 |
| serve-jump-player-seed6 | 253 (2.11 s) | ticks 0 to 414 (3.45 s) | 3.7e-12 |

## Raw functions, the engine's own Math: a million arguments each

Each cell: `same` when every one of the million answers has the same 64 bits, otherwise the share of answers that differ (and how many of those differ by more than one unit in the last place, judged from the last four bits).

Against node22 (Node 22.23.5, V8 12.4.254.21-node.57):

| function | arguments | node18 | node20 | node24 | node25 | node26 | deno | chromium | bun | spidermonkey |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `a*b + c/d (control)` | each in -30..30 | same | same | same | same | same | same | same | same | same |
| `acos` | -1..1 | same | same | same | same | same | 7.66 % | 7.66 % | 7.64 % | same |
| `asin` | -1..1 | same | same | same | same | same | 5.99 % | 5.99 % | 5.96 % | same |
| `atan2` | y, x in -20..20 | same | same | same | same | same | 17.8 % | 17.8 % | 17.8 % | same |
| `cos` | angle in -2π..2π | same | same | same | same | same | 3.35 % | 3.35 % | 3.31 % | 0.904 % |
| `cosh` | -5..5 | same | same | same | same | same | 8.17 % (109 by more than 1) | 8.17 % (109 by more than 1) | 8.16 % (110 by more than 1) | same |
| `exp` | -10..2 (damping: -rate*dt) | same | same | same | same | same | 9.81 % | 9.81 % | 9.81 % | same |
| `float break way (D/L/R)` | seed in 0..1000, break 0..23: which way the break goes | same | same | same | same | same | same | same | same | same |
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

Against chromium (Chromium 158.0.8127.36 (Playwright, headless), V8 15.8.62.31):

| function | arguments | deno | bun | spidermonkey |
| --- | --- | --- | --- | --- |
| `a*b + c/d (control)` | each in -30..30 | same | same | same |
| `acos` | -1..1 | same | 0.0662 % | 7.66 % |
| `asin` | -1..1 | same | 0.163 % | 5.99 % |
| `atan2` | y, x in -20..20 | same | 0.0867 % | 17.8 % |
| `cos` | angle in -2π..2π | same | 0.136 % | 3.14 % |
| `cosh` | -5..5 | same | 0.0752 % (1 by more than 1) | 8.17 % (109 by more than 1) |
| `exp` | -10..2 (damping: -rate*dt) | same | 0.0760 % | 9.81 % |
| `float break way (D/L/R)` | seed in 0..1000, break 0..23: which way the break goes | same | same | same |
| `hypot (2 args)` | each in -30..30 | same | 35.6 % (1836 by more than 1) | 37.2 % (3833 by more than 1) |
| `hypot (3 args)` | each in -30..30 | same | 4.53 % (11039 by more than 1) | 6.94 % (14606 by more than 1) |
| `log` | 0..100 | same | 0.0122 % | 3.38 % |
| `pow` | base 0..20, exponent -2..4 | same | same | same |
| `pow(x, 3)` | base 0..1 (the easing curves) | same | 25.7 % | 25.7 % |
| `sin` | angle in -2π..2π | same | 0.138 % | 3.15 % |
| `sin (float hash)` | seed*127.1 + k*311.7 + 0.5, seed in 0..1000, k in 0..97: the float serve's draw | same | 0.137 % | 3.11 % |
| `sinh` | -5..5 | same | 8.83 % (5069 by more than 1) | 8.85 % (5088 by more than 1) |
| `sqrt` | 0..1000 | same | same | same |
| `tan` | -1.5..1.5 | same | 0.246 % | 3.85 % |

Against bun (Bun 1.4.5, JavaScriptCore (WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5)):

| function | arguments | spidermonkey |
| --- | --- | --- |
| `a*b + c/d (control)` | each in -30..30 | same |
| `acos` | -1..1 | 7.64 % |
| `asin` | -1..1 | 5.96 % |
| `atan2` | y, x in -20..20 | 17.8 % |
| `cos` | angle in -2π..2π | 3.10 % |
| `cosh` | -5..5 | 8.16 % (110 by more than 1) |
| `exp` | -10..2 (damping: -rate*dt) | 9.81 % |
| `float break way (D/L/R)` | seed in 0..1000, break 0..23: which way the break goes | same |
| `hypot (2 args)` | each in -30..30 | 13.1 % |
| `hypot (3 args)` | each in -30..30 | 2.49 % (3639 by more than 1) |
| `log` | 0..100 | 3.38 % |
| `pow` | base 0..20, exponent -2..4 | same |
| `pow(x, 3)` | base 0..1 (the easing curves) | same |
| `sin` | angle in -2π..2π | 3.12 % |
| `sin (float hash)` | seed*127.1 + k*311.7 + 0.5, seed in 0..1000, k in 0..97: the float serve's draw | 3.08 % |
| `sinh` | -5..5 | 0.104 % (73 by more than 1) |
| `sqrt` | 0..1000 | same |
| `tan` | -1.5..1.5 | 3.85 % |

## Simulation, portable Math (stretch)

A tick is 1/120 s. "first ball difference" is the first tick at which any bit of the ball differs; "first other difference" the same for the athletes, the clock and the dice. An event is a touch (who, what, the grade), a call, a bounce or net touch, or a float breaking. Distances are the ball's, between the two engines, in millimetres, and are taken up to the first touch or call that is not the same one on the same tick (the whole run when there is none). A rally is on from its serve to the call that ends it; after the call the ball is dead and rolls about until the next serve.

### Overview

| engine | against | scenarios bit for bit the same | Mini Rally runs (of 12) with a touch or call on another tick | Mini Rally runs that became another rally (other touches, other points) | touches the same on the same tick | max mm at a touch, until then | max mm while a rally is on, until then | identical starts: max mm over a 3 s flight, bounces included | floats: draws differ / a break flips |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| node18 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| node20 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| node24 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| node25 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| node26 | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| deno | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| chromium | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| bun | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |
| spidermonkey | node22 | all | 0 | 0 | 1636 of 1636 | 0 | 0 | 0 | 0 / 0 of 103 |

### node18 (Node 18.20.8, V8 10.2.154.26-node.39) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1636 touches, 247 points, 103 floats.

### node20 (Node 20.20.2, V8 11.3.244.8-node.38) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1636 touches, 247 points, 103 floats.

### node24 (Node 24.22.3, V8 13.6.233.17-node.63) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1636 touches, 247 points, 103 floats.

### node25 (Node 25.9.0, V8 14.1.146.11-node.25) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1636 touches, 247 points, 103 floats.

### node26 (Node 26.13.1, V8 14.6.202.34-node.40) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1636 touches, 247 points, 103 floats.

### deno (Deno 2.9.6, V8 15.0.245.2-rusty) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1636 touches, 247 points, 103 floats.

### chromium (Chromium 158.0.8127.36 (Playwright, headless), V8 15.8.62.31) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1636 touches, 247 points, 103 floats.

### bun (Bun 1.4.5, JavaScriptCore (WebKit d6375c72affe0f70222cdcb45012b10f0bf3a9d5)) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1636 touches, 247 points, 103 floats.

### spidermonkey (PythonMonkey 1.5.1, SpiderMonkey (libmozjs-157a1.so)) against node22 (Node 22.23.5, V8 12.4.254.21-node.57)

Bit for bit the same in every scenario: 422640 ticks, 1636 touches, 247 points, 103 floats.

## Raw functions, portable Math (stretch): a million arguments each

Each cell: `same` when every one of the million answers has the same 64 bits, otherwise the share of answers that differ (and how many of those differ by more than one unit in the last place, judged from the last four bits).

Against node22 (Node 22.23.5, V8 12.4.254.21-node.57):

| function | arguments | node18 | node20 | node24 | node25 | node26 | deno | chromium | bun | spidermonkey |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `a*b + c/d (control)` | each in -30..30 | same | same | same | same | same | same | same | same | same |
| `acos` | -1..1 | same | same | same | same | same | same | same | same | same |
| `asin` | -1..1 | same | same | same | same | same | same | same | same | same |
| `atan2` | y, x in -20..20 | same | same | same | same | same | same | same | same | same |
| `cos` | angle in -2π..2π | same | same | same | same | same | same | same | same | same |
| `cosh` | -5..5 | same | same | same | same | same | same | same | same | same |
| `exp` | -10..2 (damping: -rate*dt) | same | same | same | same | same | same | same | same | same |
| `float break way (D/L/R)` | seed in 0..1000, break 0..23: which way the break goes | same | same | same | same | same | same | same | same | same |
| `hypot (2 args)` | each in -30..30 | same | same | same | same | same | same | same | same | same |
| `hypot (3 args)` | each in -30..30 | same | same | same | same | same | same | same | same | same |
| `log` | 0..100 | same | same | same | same | same | same | same | same | same |
| `pow` | base 0..20, exponent -2..4 | same | same | same | same | same | same | same | same | same |
| `pow(x, 3)` | base 0..1 (the easing curves) | same | same | same | same | same | same | same | same | same |
| `sin` | angle in -2π..2π | same | same | same | same | same | same | same | same | same |
| `sin (float hash)` | seed*127.1 + k*311.7 + 0.5, seed in 0..1000, k in 0..97: the float serve's draw | same | same | same | same | same | same | same | same | same |
| `sinh` | -5..5 | same | same | same | same | same | same | same | same | same |
| `sqrt` | 0..1000 | same | same | same | same | same | same | same | same | same |
| `tan` | -1.5..1.5 | same | same | same | same | same | same | same | same | same |
