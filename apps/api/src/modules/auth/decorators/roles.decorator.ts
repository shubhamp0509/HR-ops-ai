import { SetMetadata } from '@nestjs/common';
import { FEATURE_ACCESS, type Feature, type Role } from '@hr/shared';
import { ROLES_KEY } from '../auth.constants';

export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Restricts a route to the roles that can use a feature area, using the same map as the web app. */
export const RequireFeature = (feature: Feature) => Roles(...FEATURE_ACCESS[feature]);
