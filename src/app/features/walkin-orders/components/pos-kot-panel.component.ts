import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CartLine, HeldBill } from '../models/pos.models';
import { PosIconComponent } from './pos-icon.component';

export interface KotStationGroup {
  station: 'Kitchen' | 'Bakery' | 'Beverages' | 'Counter';
  emoji: string;
  items: CartLine[];
}

const TABLES = [
  'Takeaway',
  'Parcel',
  'Table 1',
  'Table 2',
  'Table 3',
  'Table 4',
  'Table 5',
  'Table 6',
  'Table 7',
  'Table 8',
];

export function classifyKotStation(name: string): KotStationGroup['station'] {
  const n = (name || '').toLowerCase();
  if (/(tea|chai|coffee|juice|lassi|shake|cold|drink|soda|water|beverage)/.test(n)) return 'Beverages';
  if (/(cake|pastry|bread|bun|biscuit|cookie|puff|bake|bakery|muffin|croissant)/.test(n)) return 'Bakery';
  if (/(samosa|vada|dosa|idli|paneer|curry|rice|biryani|roti|thali|noodle|burger|pizza|sandwich|chaat|momo)/.test(n)) {
    return 'Kitchen';
  }
  return 'Counter';
}

@Component({
  selector: 'merchant-pos-kot-panel',
  standalone: true,
  imports: [CommonModule, PosIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="kot-panel">
      <div class="kot-top-row">
        <span class="kot-label"><pos-icon name="grid" [size]="12"></pos-icon> Floor / Mode</span>
        <div class="table-grid">
          @for (tbl of tables; track tbl) {
            <button
              type="button"
              class="tbl-tile"
              [class.active]="selectedTable === tbl"
              [class.occupied]="isOccupied(tbl)"
              (click)="selectTable.emit(tbl)">
              <span>{{ tbl }}</span>
              @if (isOccupied(tbl)) {
                <span class="occ-dot" title="Held order"></span>
              }
            </button>
          }
        </div>
      </div>

      @if (stationGroups().length > 0) {
        <div class="station-strip">
          <div class="station-pills">
            @for (grp of stationGroups(); track grp.station) {
              <span class="st-pill">{{ grp.emoji }} {{ grp.station }}: {{ grp.items.length }}</span>
            }
          </div>
          <button type="button" class="btn-kot-send" (click)="dispatchKot.emit(stationGroups())">
            <pos-icon name="receipt" [size]="13"></pos-icon>
            <span>Send KOT</span>
          </button>
        </div>
      }
    </div>
  `,
  styles: [`
    .kot-panel {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px dashed #e2e8f0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .kot-label {
      display: block;
      font-size: 11px;
      font-weight: 700;
      color: #64748b;
      margin-bottom: 5px;
    }
    .table-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 5px;
    }
    .tbl-tile {
      position: relative;
      padding: 6px 4px;
      border-radius: 8px;
      border: 1.5px solid #e2e8f0;
      background: #f8fafc;
      color: #334155;
      font-size: 10.5px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;

      &.occupied {
        border-color: #f59e0b;
        background: #fffbeb;
        color: #92400e;
      }

      &.active {
        background: #6d28d9;
        border-color: #6d28d9;
        color: #ffffff;
      }
    }
    .occ-dot {
      position: absolute;
      top: 3px;
      right: 3px;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #f59e0b;
    }
    .station-strip {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      background: #f8f7ff;
      border: 1px solid #e8e5f8;
      border-radius: 10px;
      padding: 6px 8px;
    }
    .station-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .st-pill {
      font-size: 10.5px;
      font-weight: 700;
      background: #ede9fe;
      color: #5b21b6;
      padding: 2px 7px;
      border-radius: 999px;
    }
    .btn-kot-send {
      border: none;
      background: #0f172a;
      color: #ffffff;
      font-size: 11px;
      font-weight: 800;
      padding: 5px 10px;
      border-radius: 8px;
      cursor: pointer;
    }
  `],
})
export class PosKotPanelComponent {
  readonly tables = TABLES;

  @Input() selectedTable = 'Takeaway';
  @Input() heldBills: HeldBill[] = [];
  @Input() cart: CartLine[] = [];
  @Output() selectTable = new EventEmitter<string>();
  @Output() dispatchKot = new EventEmitter<KotStationGroup[]>();

  isOccupied(tbl: string): boolean {
    if (tbl === 'Takeaway' || tbl === 'Parcel') return false;
    return this.heldBills.some((b) => b.tableLabel === tbl || b.label === tbl);
  }

  readonly stationGroups = computed<KotStationGroup[]>(() => {
    const emojiMap: Record<KotStationGroup['station'], string> = {
      Kitchen: '🍳',
      Bakery: '🥐',
      Beverages: '☕',
      Counter: '📦',
    };
    const buckets = new Map<KotStationGroup['station'], CartLine[]>();
    for (const item of this.cart) {
      const st = classifyKotStation(item.name);
      const arr = buckets.get(st) || [];
      arr.push(item);
      buckets.set(st, arr);
    }
    return Array.from(buckets.entries()).map(([station, items]) => ({
      station,
      emoji: emojiMap[station],
      items,
    }));
  });
}
