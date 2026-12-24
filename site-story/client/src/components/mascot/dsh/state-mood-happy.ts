import type { DshStateModule } from './types';
import f0 from '../../../assets/whale-girl-dsh/sprites/mood-happy_00.png';
import f1 from '../../../assets/whale-girl-dsh/sprites/mood-happy_01.png';
import f2 from '../../../assets/whale-girl-dsh/sprites/mood-happy_02.png';
import f3 from '../../../assets/whale-girl-dsh/sprites/mood-happy_03.png';

const state: DshStateModule = {
  frames: [
    f0, f1, f2, f3,
  ],
  durationsMs: [170, 170, 170, 260],
  loop: true,
};

export default state;
