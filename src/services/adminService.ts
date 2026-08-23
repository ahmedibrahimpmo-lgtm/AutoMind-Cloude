/**
 * src/services/adminService.ts
 * REQ-ADMIN-002..004: Operator surface. Read-mostly.
 *
 * Everything here is derived from stored data. No counters are estimated.
 */

import type { Role } from '../domain/principal';
import type { DiagnosticRecord } from '../domain/types';
import type { VehicleRecord, VehicleTokenRecord } from '../domain/vehicle';
import type { AutoMindRepository } from '../repositories/types';
import type { PlatformRepository } from '../repositories/platform';
import { NotFoundError } from '../domain/errors';
import { KNOWLEDGE_BASE_SIZE } from '../knowledge/knowledgeBase';
import type { OtaConfigService } from './otaConfigService';
import type { RulesEngine } from './rulesEngine';
import type { IntelligenceService } from './ai/intelligenceService';

export interface PlatformStats {
  readonly knowledgeBaseCodes: number;
  readonly ruleIds: string[];
  readonly otaConfigVersion: number;
  readonly aiAvailable: boolean;
  readonly notificationTransport: string;
  readonly storageDriver: string;
  readonly uptimeSeconds: number;
}

export interface VehicleDetail {
  readonly vehicle: VehicleRecord;
  readonly tokens: VehicleTokenRecord[];
}

export class AdminService {
  constructor(
    private readonly diagnostics: AutoMindRepository,
    private readonly platform: PlatformRepository,
    private readonly config: OtaConfigService,
    private readonly rules: RulesEngine,
    private readonly intelligence: IntelligenceService,
    private readonly storageDriver: string,
    private readonly notificationTransport: string,
  ) {}

  async stats(): Promise<PlatformStats> {
    const config = await this.config.effective();
    return {
      knowledgeBaseCodes: KNOWLEDGE_BASE_SIZE,
      ruleIds: this.rules.ruleIds,
      otaConfigVersion: config.configVersion,
      aiAvailable: this.intelligence.available,
      notificationTransport: this.notificationTransport,
      storageDriver: this.storageDriver,
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  async vehicleDetail(vehicleId: string): Promise<VehicleDetail> {
    const vehicle = await this.platform.getVehicle(vehicleId);
    if (!vehicle) throw new NotFoundError('Vehicle not found.');
    const tokens = await this.platform.listVehicleTokens(vehicleId);
    return { vehicle, tokens };
  }

  async diagnosticsHistory(
    vehicleToken: string,
    limit: number,
  ): Promise<DiagnosticRecord[]> {
    const capped = Math.min(Math.max(limit, 1), 100);
    return this.diagnostics.listDiagnostics(vehicleToken, capped);
  }

  async setUserRoles(uid: string, roles: readonly Role[]): Promise<void> {
    await this.platform.setRoles(uid, roles);
  }
}
