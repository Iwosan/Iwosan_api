import 'reflect-metadata';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../auth/entities/user.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ListingReviewStatus } from './dto/admin-listing.dto';
import { MarketplaceAdminController } from './marketplace-admin.controller';
import { MarketplaceController } from './marketplace.controller';
import { MarketplaceService } from './marketplace.service';

type Handler = (...args: never[]) => unknown;

function methodOf(target: object, name: string): Handler {
  const descriptor = Object.getOwnPropertyDescriptor(target, name);
  return descriptor?.value as Handler;
}

function contextFor(handler: Handler, cls: object, role: UserRole): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  } as unknown as ExecutionContext;
}

describe('Marketplace admin verification queue controllers', () => {
  const service = {
    findForAdmin: jest.fn(),
    verify: jest.fn(),
    reject: jest.fn(),
  };
  const adminController = new MarketplaceAdminController(service as unknown as MarketplaceService);
  const controller = new MarketplaceController(
    service as unknown as MarketplaceService,
    {} as never,
    {} as never,
  );
  const rejectHandler = methodOf(MarketplaceController.prototype, 'reject');
  const verifyHandler = methodOf(MarketplaceController.prototype, 'verify');
  const listHandler = methodOf(MarketplaceAdminController.prototype, 'findListings');

  afterEach(() => jest.clearAllMocks());

  it('protects the admin queue with auth + roles guards', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, MarketplaceAdminController) as unknown[];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(RolesGuard);
    expect(Reflect.getMetadata('roles', MarketplaceAdminController)).toEqual([UserRole.ADMIN]);
  });

  it('protects approve and reject with the admin role', () => {
    for (const handler of [verifyHandler, rejectHandler]) {
      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[];
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(RolesGuard);
      expect(Reflect.getMetadata('roles', handler)).toEqual([UserRole.ADMIN]);
    }
  });

  it('forbids a non-admin from using the queue', () => {
    const guard = new RolesGuard(new Reflector());

    expect(() =>
      guard.canActivate(contextFor(listHandler, MarketplaceAdminController, UserRole.PATIENT)),
    ).toThrow(ForbiddenException);
  });

  it('forbids a non-admin from rejecting a listing', () => {
    const guard = new RolesGuard(new Reflector());

    expect(() =>
      guard.canActivate(contextFor(rejectHandler, MarketplaceController, UserRole.PHARMACIST)),
    ).toThrow(ForbiddenException);
  });

  it('allows an admin through the roles guard', () => {
    const guard = new RolesGuard(new Reflector());

    expect(
      guard.canActivate(contextFor(verifyHandler, MarketplaceController, UserRole.ADMIN)),
    ).toBe(true);
  });

  it('lists the verification queue', async () => {
    service.findForAdmin.mockResolvedValue([{ id: 'listing-uuid' }]);

    await expect(
      adminController.findListings({ status: ListingReviewStatus.PENDING }),
    ).resolves.toEqual([{ id: 'listing-uuid' }]);
    expect(service.findForAdmin).toHaveBeenCalledWith({
      status: ListingReviewStatus.PENDING,
    });
  });

  it('passes the reviewer and reason through to the service', async () => {
    service.reject.mockResolvedValue({ id: 'listing-uuid' });

    await controller.reject(
      'listing-uuid',
      { reason: 'Expired licence' },
      { user: { userId: 'admin-1' } },
    );

    expect(service.reject).toHaveBeenCalledWith('listing-uuid', 'admin-1', 'Expired licence');
  });
});
