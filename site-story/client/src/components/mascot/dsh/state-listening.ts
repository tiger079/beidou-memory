import type { DshStateModule } from './types';
import f0 from '../../../assets/whale-girl-dsh/sprites/listening_00.png';
import f1 from '../../../assets/whale-girl-dsh/sprites/listening_01.png';
import f2 from '../../../assets/whale-girl-dsh/sprites/listening_02.png';
import f3 from '../../../assets/whale-girl-dsh/sprites/listening_03.png';

const state: DshStateModule = {
  frames: [
    f0, f1, f2, f3,
  ],
  durationsMs: [220, 220, 220, 220],
  loop: true,
};

export default state;
