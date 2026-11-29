// The same bundle as entry.ts, with the inexact Math functions replaced first: imports run in
// order, so the game's modules (and three.js) are evaluated after the replacement and never see
// the engine's own sin, cos, exp, pow or hypot.
import './portableMath';
import './entry';
