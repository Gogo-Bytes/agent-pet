import type { AgentConfiguration, PetBinding } from '../../shared/configurations.js';
import type { PetAssetsState } from '../../shared/pet-assets.js';
import { Icon } from './components/icons.js';
import { Modal } from './components/Modal.js';
import { petLabel } from './home-projection.js';

export function PetBindingDialog({ binding, name, assets, petName, busy, error, onBind, onClose }: {
  binding: AgentConfiguration; name: string; assets: PetAssetsState; petName: string;
  busy: boolean; error: string; onBind: (pet: PetBinding | null) => Promise<boolean>; onClose: () => void;
}) {
  return <Modal size="sm" icon="pet" title={`给「${name}」选宠物`} closeLabel="关闭绑定窗口"
    closeDisabled={busy} onClose={() => { if (!busy) onClose(); }}>
    <div className="pet-agent-options">{assets.records.map(asset => {
      const selected = binding.pet?.assetId === asset.id ? binding.pet : null;
      return <button key={asset.id} disabled={busy} aria-pressed={!!selected} onClick={async () => {
        const pet = selected ? null : { assetId: asset.id, name: petName };
        if (await onBind(pet)) onClose();
      }}>
        <Icon name="pet" /><span>{petLabel(asset.id, selected?.name ?? petName)}</span>
        <small className="pet-agent-action">{selected ? '解除绑定' : binding.pet ? '改用这只' : '绑定'}</small>
      </button>;
    })}</div>
    {error && <p className="ap-modal-alert" role="alert">{error}</p>}
  </Modal>;
}
