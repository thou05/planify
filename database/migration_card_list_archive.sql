BEGIN;

ALTER TABLE public.lists ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;
ALTER TABLE public.cards ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

-- Legacy automation actions stored archive state in the work status.
UPDATE public.cards
SET is_archived = true,
    status = CASE WHEN is_due_date_completed THEN 'DONE' ELSE 'TODO' END
WHERE status = 'ARCHIVED';

-- Remove incoming dependencies with the deleted card, including cards deleted through their list.
ALTER TABLE public.card_relations
    DROP CONSTRAINT IF EXISTS fk_card_relation_target,
    ADD CONSTRAINT fk_card_relation_target
        FOREIGN KEY (related_card_id) REFERENCES public.cards(id) ON DELETE CASCADE;

COMMIT;
