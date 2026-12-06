'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRequireAdmin } from '@/hooks/useRequireAdmin';
import { InventoryStore } from '@/lib/storage';
import { RequisitionForm } from '@/components/requisitions/RequisitionForm';
import { IssueUsageLog } from '@/components/requisitions/IssueUsageLog';

export default function RequisitionsPage() {
  const { checking, isAdmin } = useRequireAdmin();
  const [store, setStore] = useState<InventoryStore>({
    items: [],
    transactions: [],
    requisitions: [],
  });
  const [loading, setLoading] = useState(true);

  const loadAdminStore = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/store', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setStore({
        items: data.items || [],
        transactions: data.transactions || [],
        requisitions: data.requisitions || [],
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      loadAdminStore();
    }
  }, [isAdmin, loadAdminStore]);

  const handleCreateRequisition = async (payload: {
    itemId: string;
    qtyRequested: number;
    qtyWaste?: number;
    date: string;
    requestedBy: string;
    notes: string;
  }) => {
    await fetch('/api/admin/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op: 'CREATE_REQUISITION',
        ...payload,
      }),
    });
    await loadAdminStore();
  };

  const handleSaveFulfillment = async (payload: {
    requisitionId: string;
    qtyIssued: number;
    qtyUsed: number;
    qtyWaste: number;
    issuedBy: string;
  }) => {
    await fetch('/api/admin/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op: 'UPDATE_FULFILLMENT',
        ...payload,
      }),
    });
    await loadAdminStore();
  };

  if (checking || !isAdmin) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
        Verifying admin access...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">
          Scheduled Requisitions &amp; Usage Tracking
        </h1>
        <p className="text-sm text-stone-500">
          Submit requests by schedule day and record exact quantities issued, used, and wasted.
        </p>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
          Loading requisitions from Neon...
        </div>
      ) : (
        <>
          <RequisitionForm
            items={store.items}
            onCreateRequisition={handleCreateRequisition}
          />

          <IssueUsageLog
            requisitions={store.requisitions}
            onSaveFulfillment={handleSaveFulfillment}
          />
        </>
      )}
    </div>
  );
}