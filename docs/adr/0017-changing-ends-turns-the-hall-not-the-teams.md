# Changing ends turns the hall, not the teams

In a match the teams change ends after every set. In the simulation the home
team plays on +z and faces -z: the camera, the formations, the autopilots and
every "our side" test rest on that, and AGENTS.md states it as the frame. So
at a change of ends each team keeps its half, and everything that belongs to
the hall is turned half a turn round the centre of the court instead
(`Arena.setEnds`, on the `changeEnds` event): the stands and the crowd, the
boards, the lights and their shadows, the sky, the referee's stand, and the
one camera that stands in the hall, the whole-point replay's. To a player on
the court that is the other end of the hall, exactly: a half-turn about the
vertical is a rotation, not a mirror, so left stays left. Moving the home
team to -z was turned down: it changes nothing a player can see that the turn
does not, and it would put a sign on every one of those places for the sake
of a number nobody looks at.

## Consequences

- The simulation knows the ends as `Match.ends`, and uses it for two things,
  the two places in the hall that the play can meet and that are not the
  same from both ends. One is the side of the court the benches are on, where
  the player who is off stands. The other is the referee's stand, which is
  solid: a body goes round it, a dive stops short of it and the way round a
  post is longer on its side. The match tells the simulation which post it
  is by (`Simulation.refSide`) in the same breath as it sends `changeEnds`,
  so the stand a player runs into is the one on the screen.
- The net, the posts and the antennae are the same from both ends and their
  shaders read the court's own coordinates, so they are not turned. Anything
  new that stands in the hall goes in `Arena.group` and turns with it; anything
  drawn about the lens or outside the group needs its own line in `setEnds`.
- A replay of a point played before a change of ends, watched after it, shows
  the hall as it stands now, not as it stood then: the replay records the
  athletes and the ball, not the hall.
- A drill that is not a match always finds the hall as it was built: the match
  turns it back when it is torn down.
