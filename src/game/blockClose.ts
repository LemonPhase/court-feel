import { BLOCK } from '../config';
import type { Athlete } from './athlete';
import type { BallEntity } from './ballEntity';

/**
 * Is a jump pressed now a block on the move (`BLOCK.close`), and which way along the net (world x)? It
 * is when the player is at the net and pushes along it, more than to it or off it, under a ball the
 * other team has on their side. 0: any other jump (standing still, an approach, a slide, a second
 * ball, anything off the net), which is planted as it always was.
 */
export function closeWay(a: Athlete, ball: Pick<BallEntity, 'inPlay' | 'lastTouch' | 'pos'>): 1 | -1 | 0 {
  const { moveX, moveZ } = a.cmd;
  const off = a.pos.z * a.side;
  if (off <= 0 || off > BLOCK.netMax) return 0;
  if (!ball.inPlay || !ball.lastTouch || ball.lastTouch.side === a.side || ball.pos.z * a.side >= 0) return 0;
  if (Math.abs(moveX) < BLOCK.close.push || Math.abs(moveX) < Math.abs(moveZ)) return 0;
  return moveX > 0 ? 1 : -1;
}
