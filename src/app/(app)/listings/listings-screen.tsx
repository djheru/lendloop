"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { ToolView } from "@convex/model/tools";
import { PageHeading } from "@/components/layout/app-header";
import { ListingRow } from "@/components/tools/listing-row";
import { ToolForm } from "@/components/tools/tool-form";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { useRun } from "@/components/ui/use-run";
import { ListToolButton } from "../_shell/list-tool-button";

export const ListingsScreen = () => {
  const tools = useQuery(api.tools.listMine);
  const updateTool = useMutation(api.tools.update);
  const removeTool = useMutation(api.tools.remove);
  const { notify } = useToast();
  const { run, pending } = useRun();
  const [editing, setEditing] = useState<ToolView | null>(null);
  const [deleting, setDeleting] = useState<ToolView | null>(null);

  const confirmDelete = async (tool: ToolView): Promise<void> => {
    await run(() => removeTool({ toolId: tool._id }), { success: `${tool.name} is off the board.` });
    setDeleting(null);
  };

  return (
    <>
      <PageHeading title="My listings" action={<ListToolButton />}>
        The tools you lend. You can change or delete a listing at any time.
      </PageHeading>

      {tools === undefined && <p className="text-muted">Loading your listings</p>}

      {tools?.length === 0 && (
        <EmptyState title="Nothing listed yet" action={<ListToolButton />}>
          List a tool you can spare for a few days. Your neighbors see it on the board and ask you before they
          borrow it.
        </EmptyState>
      )}

      {tools !== undefined && tools.length > 0 && (
        <ul aria-label="Your listings" className="border-t-[1.5px] border-ink">
          {tools.map((tool) => (
            <ListingRow
              key={tool._id}
              tool={tool}
              onEdit={() => setEditing(tool)}
              onDelete={() => setDeleting(tool)}
            />
          ))}
        </ul>
      )}

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title="Change listing">
        {editing && (
          <ToolForm
            key={editing._id}
            initial={{
              name: editing.name,
              category: editing.category,
              condition: editing.condition,
              description: editing.description,
            }}
            submitLabel="Save changes"
            onCancel={() => setEditing(null)}
            onSubmit={async (values) => {
              await updateTool({ toolId: editing._id, ...values });
              setEditing(null);
              notify("Changes saved.");
            }}
          />
        )}
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this listing?"
        confirmLabel="Delete listing"
        pending={pending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && void confirmDelete(deleting)}
      >
        {deleting?.name} comes off the board. Open requests for it are declined and the borrowers are told.
      </ConfirmDialog>
    </>
  );
};
