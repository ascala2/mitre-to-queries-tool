import { redirect } from 'next/navigation';

/** /check is linked from articles; the instant check lives on the homepage. */
export default function CheckIndex() {
  redirect('/#check');
}
