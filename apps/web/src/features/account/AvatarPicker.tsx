import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, Trash2 } from 'lucide-react';
import { Button, Spinner, toast } from '@sls/ui';
import { errorMessage } from '../../services/api';
import { profileApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { fileToAvatarDataUrl } from './avatar';
import { Avatar } from './Avatar';

/** Choose, change or remove the profile photo. */
export function AvatarPicker({ name, url }: { name: string; url: string | null }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.me });
    void qc.invalidateQueries({ queryKey: queryKeys.profile });
  };
  const upload = useMutation({
    mutationFn: async (file: File) => profileApi.setAvatar(await fileToAvatarDataUrl(file)),
    onSuccess: () => {
      refresh();
      toast.success('Photo saved');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: profileApi.removeAvatar,
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={name} url={url} className="size-16 text-xl" />
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/heic"
        className="sr-only"
        aria-label="Profile photo"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) upload.mutate(file);
        }}
      />
      <Button
        variant="secondary"
        disabled={upload.isPending}
        onClick={() => input.current?.click()}
      >
        {upload.isPending ? (
          <Spinner label="Saving photo" />
        ) : (
          <Camera aria-hidden className="size-4" />
        )}
        {url ? 'Change photo' : 'Add a photo'}
      </Button>
      {url && (
        <Button variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate()}>
          <Trash2 aria-hidden className="size-4" /> Remove
        </Button>
      )}
    </div>
  );
}
