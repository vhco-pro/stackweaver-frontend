import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AnsibleValueHint } from './AnsibleValueHint';

describe('AnsibleValueHint', () => {
  it('explains the types and quotes of an environment variable', () => {
    render(<AnsibleValueHint id="value-hint" category="env" />);
    const hint = screen.getByText(/Put the value in single quotes to keep it as text/);
    expect(hint).toHaveTextContent('OpenTofu runs receive the quotes as part of the value.');
    expect(hint).toHaveAttribute('id', 'value-hint');
  });

  it('says nothing for a Terraform variable, which Ansible does not receive', () => {
    const { container } = render(<AnsibleValueHint id="value-hint" category="terraform" />);
    expect(container).toBeEmptyDOMElement();
  });
});
