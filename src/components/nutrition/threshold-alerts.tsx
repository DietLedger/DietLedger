'use client';

import { useMemo, useState } from 'react';
import type { FoodLogEntryRecord, NutritionProfileRecord } from '@/lib/types';
import { nutrientUnit } from '@/components/dietary/nutrient-units';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { X, AlertTriangle } from 'lucide-react';

interface ThresholdAlertsProps {
  entries: FoodLogEntryRecord[];
  profile?: NutritionProfileRecord | null;
  date?: string;
  dietaryProfile?: import('@/lib/types').DietaryProfileRecord | null;
}

interface NutrientAlert {
  nutrient: string;
  current: number;
  max: number;
  percent: number | null;
  level: 'warning' | 'danger';
  unit: string;
}

const NUTRIENT_FIELDS: Record<string, keyof FoodLogEntryRecord> = {
  sodium: 'sodium',
  sugar: 'totalSugars',
  totalSugars: 'totalSugars',
  addedSugars: 'addedSugars',
  dietaryFiber: 'dietaryFiber',
  saturatedFat: 'saturatedFat',
  cholesterol: 'cholesterol',
  calories: 'calories',
  totalFat: 'totalFat',
  totalCarbs: 'totalCarbs',
  protein: 'protein',
  fiber: 'dietaryFiber',
  transFat: 'transFat',
  vitaminD: 'vitaminD',
  calcium: 'calcium',
  iron: 'iron',
  potassium: 'potassium',
};

export function ThresholdAlerts({ entries, profile, date, dietaryProfile }: ThresholdAlertsProps) {
  const scope = JSON.stringify([
    profile?.id ?? entries[0]?.profileId,
    dietaryProfile?.id,
    date ?? entries[0]?.date,
    dietaryProfile?.nutrientThresholds,
  ]);
  const [dismissedScope, setDismissedScope] = useState<string | null>(null);

  const alerts = useMemo(() => {
    const result: NutrientAlert[] = [];
    if (!dietaryProfile || entries.length === 0) return result;

    const totals: Record<string, number> = {};
    for (const entry of entries) {
      for (const [nutrient, field] of Object.entries(NUTRIENT_FIELDS)) {
        totals[nutrient] = (totals[nutrient] ?? 0) + ((entry[field] as number | undefined) ?? 0);
      }
    }

    for (const threshold of dietaryProfile.nutrientThresholds) {
      if (!Object.hasOwn(NUTRIENT_FIELDS, threshold.nutrient)) continue;
      const current = totals[threshold.nutrient] ?? 0;
      const max = threshold.dailyMax;
      if (max == null || !Number.isFinite(max) || max < 0) continue;

      // A zero maximum is a real limit, but has no meaningful percentage.
      const percent = max === 0 ? null : Math.round((current / max) * 100);
      if (percent === null ? current > 0 : percent >= 50) {
        result.push({
          nutrient: threshold.nutrient,
          current,
          max,
          percent,
          level: percent === null || percent >= 80 ? 'danger' : 'warning',
          unit: nutrientUnit(threshold.nutrient),
        });
      }
    }

    return result.sort((a, b) => {
      if (a.percent === null) return b.percent === null ? 0 : -1;
      if (b.percent === null) return 1;
      return b.percent - a.percent;
    });
  }, [entries, dietaryProfile]);

  if (dismissedScope === scope || alerts.length === 0) return null;

  return (
    <div className="space-y-2">
      {alerts.map((alert) => (
        <Alert
          key={alert.nutrient}
          variant={alert.level === 'danger' ? 'destructive' : 'default'}
          className="relative"
        >
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-sm flex items-center justify-between">
            <span>
              {alert.current.toLocaleString()}{alert.unit} {alert.nutrient} — {alert.percent === null ? 'exceeds daily max' : `${alert.percent}% of daily max`} ({alert.max.toLocaleString()}{alert.unit})
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-5 w-5 absolute top-2 right-2"
              aria-label="Dismiss daily alerts"
              onClick={() => setDismissedScope(scope)}
            >
              <X className="h-3 w-3" />
            </Button>
          </AlertDescription>
        </Alert>
      ))}
    </div>
  );
}
