import type { ToolView } from "@convex/model/tools";
import { CategoryIcon } from "@/components/brand/category-icon";
import { Button } from "@/components/ui/button";
import { describeAvailability, describeTool } from "./tool-summary";

interface ListingRowProps {
  tool: ToolView;
  onEdit: () => void;
  onDelete: () => void;
}

/** One of the caller's own listings, with the two things an owner can do. */
export const ListingRow = ({ tool, onEdit, onDelete }: ListingRowProps) => (
  <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-3 border-b border-line py-5 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
    <CategoryIcon category={tool.category} className="h-11 w-11 text-board" />
    <div className="min-w-0">
      <h3 className="font-display text-[1.75rem] leading-none font-bold break-words uppercase">
        {tool.name}
      </h3>
      <p className="mt-1 text-muted">{describeTool(tool)}</p>
    </div>
    <p className="col-span-2 font-medium sm:col-span-1 sm:text-right">{describeAvailability(tool)}</p>
    <div className="col-span-2 flex gap-2 sm:col-span-1">
      <Button variant="secondary" size="sm" onClick={onEdit} aria-label={`Edit ${tool.name}`}>
        Edit
      </Button>
      <Button variant="danger" size="sm" onClick={onDelete} aria-label={`Delete ${tool.name}`}>
        Delete
      </Button>
    </div>
  </li>
);
