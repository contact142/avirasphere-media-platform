import {
  nextAction,
  stateLabels,
  vehicleName,
  type InventoryItem,
} from "@avirasphere/contracts";
import { Icon } from "./Icon";

export interface InventoryTableProps {
  readonly items: readonly InventoryItem[];
  readonly selectedId: string | null;
  readonly onSelect: (item: InventoryItem) => void;
  readonly onClearFilters: () => void;
}

function StateBadge({ item }: { readonly item: InventoryItem }) {
  return (
    <span className="state-badge" data-state={item.state}>
      <span className="state-badge__dot" aria-hidden="true" />
      {stateLabels[item.state]}
    </span>
  );
}

export function InventoryTable({ items, selectedId, onSelect, onClearFilters }: InventoryTableProps) {
  if (items.length === 0) {
    return (
      <div className="empty-state">
        <span className="empty-state__icon"><Icon name="search" /></span>
        <h3>No synthetic inventory matches</h3>
        <p>Clear the queue or search to return to the full pilot inventory.</p>
        <button type="button" className="button button--secondary" onClick={onClearFilters}>
          Clear filters
        </button>
      </div>
    );
  }

  return (
    <div className="inventory-table-wrap">
      <table className="inventory-table">
        <thead>
          <tr>
            <th scope="col">Vehicle</th>
            <th scope="col">Workflow</th>
            <th scope="col">Health</th>
            <th scope="col">Updated</th>
            <th scope="col"><span className="sr-only">Action</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const isSelected = item.id === selectedId;
            return (
              <tr key={item.id} data-selected={isSelected || undefined}>
                <td data-label="Vehicle">
                  <button
                    type="button"
                    className="vehicle-cell"
                    aria-pressed={isSelected}
                    onClick={() => onSelect(item)}
                  >
                    <span className="vehicle-thumb" data-color={item.color.toLowerCase().includes("red") ? "red" : "blue"}>
                      <Icon name="car" />
                    </span>
                    <span>
                      <strong>{vehicleName(item)}</strong>
                      <span>{item.stockNumber} · {item.color}</span>
                    </span>
                  </button>
                </td>
                <td data-label="Workflow">
                  <StateBadge item={item} />
                  {(item.state === "processing" || item.state === "uploading") && (
                    <span className="progress-line" aria-label={`${item.progress}% complete`}>
                      <span style={{ width: `${item.progress}%` }} />
                    </span>
                  )}
                </td>
                <td data-label="Health">
                  <span className="health-label" data-health={item.syncHealth}>
                    {item.syncHealth === "healthy" ? "Synced" : item.syncHealth === "stale" ? "Sync delayed" : "Conflict"}
                  </span>
                </td>
                <td data-label="Updated">
                  <span className="updated-label">{item.updatedLabel}</span>
                  <span className="assignee-label">{item.assignee ?? "Unassigned"}</span>
                </td>
                <td className="row-action">
                  <button type="button" className="icon-button" aria-label={`${nextAction(item)} for ${vehicleName(item)}`} onClick={() => onSelect(item)}>
                    <Icon name="arrow" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
