# A first touch is aimed, then spread by the ball, and a Perfect press is never worse than semi-system

Until 0.2.0 every pass, free ball and dig was aimed at the setter's spot and missed it by a disc set
by the timing grade alone: a Perfect pass came down within 15 cm at the same height whatever was
served, and a hard spike was dug to the setter like a float. Real reception breaks with the serve
(elite men pass a slow serve perfectly about 63% of the time, one over 98 km/h about 14%:
[research](../first-touch/research.md)). Now a first touch is still aimed, automatically (the
setter's target; for an attack a dig target of its own, high, 2.5 m off the net, the middle), then
spread on three axes by how hard the ball is to pass and the timing, with part of it coming off the
arms the way the ball bounces and the spin kicking a topspin serve higher (`CONTACT.firstTouch`,
src/game/firstTouch.ts). Turned down: an outcome table (grade and difficulty to a zone, then a spot),
which hits the published shares exactly but plays like dice; and the platform's bounce alone, the
most honest physics, which lets a perfectly timed press go anywhere. The player does not aim the
pass: on a real court the arms aim it, which a key press cannot.

Two things are bent on purpose. **A Perfect press is always a good ball**: never shanked (except the
AI digging a person's hard spike, `CONTACT.userSpikeShank`,
[0016](0016-the-ai-is-kinder-to-a-person-through-its-skill-never-its-body.md)), never over the net,
never worse than semi-system; one the spread would take further is drawn again with less of it. A
real pro still shanks a 100 km/h serve now and then, but in a game the timing is all the player
controls, and a perfect press that ends out of system reads as unfair, not real (MatusGib,
2026-12-05). **The gameplay allowance**: the all-AI shares are tuned to elite men's plus about 10
points in system, taken from out of system and errors, so rallies still happen.
