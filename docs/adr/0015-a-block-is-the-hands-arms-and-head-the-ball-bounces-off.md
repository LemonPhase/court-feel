# A block is the hands, the arms and the head the ball bounces off

[0013](0013-a-block-is-two-hands-the-ball-bounces-off.md) made the block four
plates: two hands and two forearms. Pressed, the forearms cross the net's
plane 0.3-0.5 m over the tape, so a spike skimming the tape straight into a
middle went under its arms onto its floor untouched, where a real block sealed
on the net meets it with the upper arms or the face. Now each blocker has
seven plates in the simulation (src/game/blockHands.ts): two hands, two
forearms, two upper arms from the elbows to the shoulder joints, and the head
between them, from the base of the neck to the top of the skull, sized from
the body's proportions (src/game/proportions.ts). Any part of the body may
touch the ball (FIVB 9.2.1). The arms and the head are braced like the
forearms, with the arm's mass behind them, and a ball is shared between two
plates only when they are the same part. Everything else in 0013 holds: the
ball comes off a plate by an impulse (src/physics/handContact.ts), what the
touch is called is read from where the ball then goes, and the drawn block
follows the simulation's. A full body of capsules (a torso, a neck, shoulders)
was turned down: under the arms is the blocker's own side of the net, which a
ball over the tape cannot reach, and seven plates close the gap a player
notices and stay cheap and testable.

## Consequences

The grade line names a touch on them "arms" and "head". `BLOCK.upperArmWidth`
and `BLOCK.head.width` are the only new sizes in config: the head's height
scales with the blocker's, as the arms do.
