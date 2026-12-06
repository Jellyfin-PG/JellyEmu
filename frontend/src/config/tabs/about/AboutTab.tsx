import React from 'react';
import { Card, CardBody, Button } from '@heroui/react';
import { Info, Heart, Users, ExternalLink } from 'lucide-react';

const GithubIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12Z" />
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
                <span className="text-white font-medium">RetroKit (Libretro + EmulatorJS + Play! + PICO-8)</span>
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
