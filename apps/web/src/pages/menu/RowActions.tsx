import { t } from "../../lib/i18n";
import { Button } from "../../ui/controls";
import { Cell } from "../../ui/layout";

/** Edit and Delete at the end of a table row (tablet width and up). */
export function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <Cell wide className="whitespace-nowrap text-right">
      <Button variant="ghost" onClick={onEdit}>
        {t("office.edit")}
      </Button>
      <Button variant="dangerGhost" onClick={onDelete}>
        {t("office.delete")}
      </Button>
    </Cell>
  );
}
