import type { DshStateModule } from './types';
import f0 from '../../../assets/whale-girl-dsh/sprites/idle_00.png';
import f1 from '../../../assets/whale-girl-dsh/sprites/idle_01.png';
import f2 from '../../../assets/whale-girl-dsh/sprites/idle_02.png';
import f3 from '../../../assets/whale-girl-dsh/sprites/idle_03.png';
import f4 from '../../../assets/whale-girl-dsh/sprites/idle_04.png';
import f5 from '../../../assets/whale-girl-dsh/sprites/idle_05.png';

const state: DshStateModule = {
  frames: [
    f0, f1, f2, f3, f4, f5,
  ],
  durationsMs: [420, 300, 300, 380, 110, 380],
  loop: true,
};

export default state;
