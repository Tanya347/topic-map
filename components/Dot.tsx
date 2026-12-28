import { STATUS_LABEL, type Status } from '@/lib/types'

export const Dot = ({ status }: { status: Status }) => <span className={`dot ${status}`} role="img" aria-label={STATUS_LABEL[status]} />
