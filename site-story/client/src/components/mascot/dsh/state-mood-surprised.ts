import type { DshStateModule } from './types';
import f0 from '../../../assets/whale-girl-dsh/sprites/mood-surprised_00.png';
import f1 from '../../../assets/whale-girl-dsh/sprites/mood-surprised_01.png';
import f2 from '../../../assets/whale-girl-dsh/sprites/mood-surprised_02.png';
import f3 from '../../../assets/whale-girl-dsh/sprites/mood-surprised_03.png';

const state: DshStateModule = {
  frames: [
    f0, f1, f2, f3,
  ],
  durationsMs: [120, 160, 160, 400],
  loop: true,
};

export default state;
