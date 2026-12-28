type Props = { status: 'idle' | 'starting' | 'disabled'; onPress: () => void };

export function CallButton({ status, onPress }: Props) {
  return (
    <button className="ytc-button" type="button" disabled={status !== 'idle'} onClick={onPress}>
      {status === 'starting' ? 'Calling the ghosts…' : 'Call the ghosts'}
    </button>
  );
}
