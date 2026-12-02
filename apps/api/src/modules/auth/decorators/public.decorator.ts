import { SetMetadata } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '../auth.constants';

/** Skips authentication. Every route is authenticated unless marked with this. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
