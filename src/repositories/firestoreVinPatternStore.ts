/**
 * src/repositories/firestoreVinPatternStore.ts
 *
 * REQ-VIN-001: confirmed VIN patterns survive restarts. One document per
 * pattern key (chars 1-8 + year code, and chars 1-8 alone); only the
 * pattern is stored, never a full VIN.
 */

import * as admin from 'firebase-admin';

import type { ConfirmedIdentity, VinPatternStore } from '../services/vinIdentityService';

const docId = (key: string) => key.replace('|', '_');

export class FirestoreVinPatternStore implements VinPatternStore {
  private readonly db: admin.firestore.Firestore;

  constructor() {
    if (admin.apps.length === 0) admin.initializeApp();
    this.db = admin.firestore();
  }

  async get(key: string): Promise<ConfirmedIdentity | null> {
    const snap = await this.db.collection('vinPatterns').doc(docId(key)).get();
    const d = snap.data();
    if (!d || typeof d.make !== 'string' || typeof d.model !== 'string') return null;
    return {
      make: d.make,
      model: d.model,
      year: Number(d.year),
      body: d.body ?? undefined,
      engine: d.engine ?? undefined,
    };
  }

  async set(key: string, id: ConfirmedIdentity): Promise<void> {
    await this.db
      .collection('vinPatterns')
      .doc(docId(key))
      .set(
        {
          pattern: key,
          make: id.make,
          model: id.model,
          year: id.year,
          body: id.body ?? null,
          engine: id.engine ?? null,
          confirmations: admin.firestore.FieldValue.increment(1),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
  }
}
