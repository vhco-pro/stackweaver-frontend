import { FieldHint } from '@/components/ui/field';

/** Says how an environment variable's text reaches an Ansible job (ansibleValue in core/services/variable). */
export function AnsibleValueHint({ id, category }: { id: string; category: string }) {
  if (category !== 'env') return null;
  return (
    <FieldHint id={id} className="mt-1">
      Ansible jobs receive true, 3 and [a, b] as a boolean, a number and a list. Put the value in single quotes to
      keep it as text. OpenTofu runs receive the quotes as part of the value.
    </FieldHint>
  );
}
