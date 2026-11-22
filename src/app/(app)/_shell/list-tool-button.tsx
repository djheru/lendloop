"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import { ToolForm } from "@/components/tools/tool-form";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";

/** The button that opens the form to list a tool. Two pages show it. */
export const ListToolButton = () => {
  const createTool = useMutation(api.tools.create);
  const { notify } = useToast();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button onClick={() => setOpen(true)}>List a tool</Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="List a tool"
        description="Hang it on the board for your neighbors."
      >
        <ToolForm
          submitLabel="Hang it on the board"
          onCancel={() => setOpen(false)}
          onSubmit={async (values) => {
            await createTool(values);
            setOpen(false);
            notify(`${values.name} is on the board.`);
          }}
        />
      </Dialog>
    </>
  );
};
