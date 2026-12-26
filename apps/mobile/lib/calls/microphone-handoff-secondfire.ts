// A timeout cancels the waiter. Only a native acknowledgement releases the microphone.
function microphone() {
  const owners = new Set<Promise<void>>();
  return {
    hold() {
      let release!: () => void;
      const owner = new Promise<void>((resolve) => {
        release = resolve;
      });
      owners.add(owner);
      return () => {
        owners.delete(owner);
        release();
      };
    },
    get busy() {
      return owners.size !== 0;
    },
    async released() {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          Promise.all(owners).then(() => !owners.size),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(false), 1500);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export const detectorMic = microphone();
export const ordinaryMic = microphone();
