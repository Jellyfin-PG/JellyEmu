import React from 'react';
import { Card, CardBody, Button } from '@heroui/react';
import { Info, Heart, Users, ExternalLink } from 'lucide-react';

const GithubIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12Z" />
  </svg>
);

const DiscordIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
  </svg>
);

const KofiIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M23.881 8.948c-.773-4.085-4.859-4.593-4.859-4.593H.723c-.604 0-.679.798-.679.798s-.082 7.324-.022 11.822c.164 2.424 2.586 2.672 2.586 2.672s8.267-.023 11.966-.049c2.438-.426 2.683-2.566 2.658-3.734 4.352.24 7.422-2.831 6.649-6.916zm-11.062 3.511c-1.246 1.453-4.011 3.976-4.011 3.976s-.121.119-.31.023c-.076-.057-.108-.09-.108-.09-.443-.441-3.368-3.049-4.034-3.954-.709-.965-1.041-2.7-.091-3.71.951-1.01 3.005-1.086 4.363.407 0 0 1.565-1.782 3.468-.963 1.904.82 1.832 3.011.723 4.311zm6.173.478c-.928.116-1.682.028-1.682.028V7.284h1.77s1.971.551 1.971 2.638c0 1.913-.985 2.667-2.059 3.015z" />
  </svg>
);

export const AboutTab: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-bold text-white flex items-center gap-2">
          <Info className="w-5 h-5 text-primary" />
          About JellyEmu
        </h3>
        <p className="text-sm text-slate-300">Seamless retro games emulation and library indexing for Jellyfin Media Server.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="bg-[#18181b]/90 border border-white/10 shadow-md backdrop-blur-sm">
          <CardBody className="p-6 space-y-4">
            <h4 className="font-bold text-white text-base">Project Information</h4>
            <div className="space-y-2 text-xs text-slate-200">
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-slate-400 font-medium">Plugin Version</span>
                <span className="font-mono font-semibold text-white">{__APP_VERSION__}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-slate-400 font-medium">Core Runtime</span>
                <span className="font-mono font-semibold text-white">RetroKit v{__RETROKIT_VERSION__}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/10">
                <span className="text-slate-400 font-medium">Target Jellyfin Server</span>
                <span className="text-white font-medium">v10.11.x - v12.x.x</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-slate-400 font-medium">License</span>
                <span className="text-white font-medium">MIT</span>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap gap-2.5">
              <Button
                as="a"
                href="https://groups.google.com/u/1/g/jellyemu"
                target="_blank"
                rel="noopener noreferrer"
                size="sm"
                variant="flat"
                color="secondary"
                startContent={<Users className="w-4 h-4" />}
              >
                Google Groups Community
              </Button>
              <Button
                as="a"
                href="https://github.com/Jellyfin-PG/JellyEmu"
                target="_blank"
                rel="noopener noreferrer"
                size="sm"
                variant="flat"
                color="primary"
                startContent={<GithubIcon className="w-4 h-4" />}
              >
                GitHub Repository
              </Button>
              <Button
                as="a"
                href="https://discord.gg/r3nTJdn7Vd"
                target="_blank"
                rel="noopener noreferrer"
                size="sm"
                variant="flat"
                className="bg-[#5865F2]/20 text-[#8ea1e1] hover:bg-[#5865F2]/30"
                startContent={<DiscordIcon className="w-4 h-4" />}
              >
                Discord Server
              </Button>
              <Button
                as="a"
                href="https://ko-fi.com/grimmdev"
                target="_blank"
                rel="noopener noreferrer"
                size="sm"
                variant="flat"
                className="bg-[#FF5E5B]/15 text-[#ff8582] hover:bg-[#FF5E5B]/25"
                startContent={<KofiIcon className="w-4 h-4" />}
              >
                Ko-fi
              </Button>
              <Button
                as="a"
                href="https://github.com/Jellyfin-PG/JellyEmu/issues"
                target="_blank"
                rel="noopener noreferrer"
                size="sm"
                variant="flat"
                className="bg-white/10 text-slate-200 hover:bg-white/15"
                startContent={<ExternalLink className="w-4 h-4" />}
              >
                Report Issues
              </Button>
            </div>
          </CardBody>
        </Card>

        <Card className="bg-[#18181b]/90 border border-white/10 shadow-md backdrop-blur-sm">
          <CardBody className="p-6 space-y-4">
            <h4 className="font-bold text-white text-base flex items-center gap-2">
              <Heart className="w-4 h-4 text-danger" />
              Credits & Acknowledgements
            </h4>
            <ul className="text-xs text-slate-200 space-y-2.5">
              <li><strong className="text-white">RetroKit:</strong> Unified WebAssembly emulation orchestrator.</li>
              <li><strong className="text-white">Libretro &amp; EmulatorJS:</strong> Cross-platform WebAssembly emulation cores.</li>
              <li><strong className="text-white">HeroUI &amp; Framer Motion:</strong> Modern UI component suite.</li>
              <li><strong className="text-white">Jellyfin Community:</strong> Open-source media server development.</li>
            </ul>
          </CardBody>
        </Card>
      </div>
    </div>
  );
};
