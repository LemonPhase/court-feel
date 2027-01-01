# A joust is a held ball, and only on the net

Everywhere in the game a ball leaves the hand at the moment it is touched. A joust is the one
exception: for about a third of a second two players push the same ball against each other over
the tape (`src/game/joust.ts`), and it is `CONTACT.joust.net` that says how close to the net it has
to be. The rules make the same exception: a ball may not be caught or thrown, but two opponents may
hold one between them over the net, play goes on, and the team it falls to has three hits.

So the same press away from the net is drawn the same way, pushes the ball towards the block, and is
called a lift. Turned down: ignoring the press there, which leaves a player wondering what they did
wrong; and turning it into a tip, which hands out a free shot for the wrong decision.

Who wins leans on the push: how well it is timed first (hands that waited for the ball have little left
to push with, as coaches teach), then how high and how square they are. The better push wins most of
the time, not always. An AI player's timing varies, by its level (`AI.joust`). Near a sideline, looking out past it wipes the ball off their
hands instead of going through them.

It takes two to hold a ball: a blocker who takes the hands away (hides them) from a joust leaves the
other player carrying it alone, and that is a lift too (MatusGib, 2026-12-26).

A tip never holds the ball, however it is timed. A tap waits with the hand up and meets the ball once.
