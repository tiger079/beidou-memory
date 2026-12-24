import type { DshStateModule } from './types';
import f0 from '../../../assets/whale-girl-dsh/sprites/speaking_00.png';
import f1 from '../../../assets/whale-girl-dsh/sprites/speaking_01.png';
import f2 from '../../../assets/whale-girl-dsh/sprites/speaking_02.png';
import f3 from '../../../assets/whale-girl-dsh/sprites/speaking_03.png';

const state: DshStateModule = {
  frames: [
    f0, f1, f2, f3,
  ],
  durationsMs: [110, 100, 140, 100],
  loop: true,
};

export default state;
