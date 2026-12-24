import type { DshStateModule } from './types';
import f0 from '../../../assets/whale-girl-dsh/sprites/jumping_00.png';
import f1 from '../../../assets/whale-girl-dsh/sprites/jumping_01.png';
import f2 from '../../../assets/whale-girl-dsh/sprites/jumping_02.png';
import f3 from '../../../assets/whale-girl-dsh/sprites/jumping_03.png';
import f4 from '../../../assets/whale-girl-dsh/sprites/jumping_04.png';
import f5 from '../../../assets/whale-girl-dsh/sprites/jumping_05.png';

const state: DshStateModule = {
  frames: [
    f0, f1, f2, f3, f4, f5,
  ],
  durationsMs: [120, 110, 200, 110, 160, 500],
  loop: false,
};

export default state;
