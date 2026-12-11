import { Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { downloadBase64File, XLSX_MIME } from "@/lib/download-file";

export function ExportButton({
  onExport,
  isPending,
  disabled,
}: {
  onExport: () => Promise<{ filename: string; base64: string }>;
  isPending: boolean;
  disabled?: boolean;
}) {
  const { data: session } = authClient.useSession();
  if (session?.user?.role !== "admin") return null;

  return (
    <Button
      variant="outline"
      disabled={disabled || isPending}
      onClick={async () => {
        try {
          downloadBase64File(await onExport(), XLSX_MIME);
        } catch (err) {
          toast.error(`Export failed: ${(err as Error).message}`);
        }
      }}
    >
      <Download />
      {isPending ? "Exporting..." : "Export"}
    </Button>
  );
}
