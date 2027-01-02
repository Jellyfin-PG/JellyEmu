namespace JellyEmu.Utilities
{
    /// <summary>
    /// Shared allow-list and URL builder for proxying external metadata provider
    /// preview images through JellyEmu so browser hotlink/Cloudflare/COEP rules
    /// never block Identify or metadata search thumbnails.
    /// </summary>
    public static class MetadataImageProxy
    {
        private static readonly HashSet<string> ExactAllowedHosts = new(StringComparer.OrdinalIgnoreCase)
        {
            "cdn.thegamesdb.net",
            "images.igdb.com",
            "media.rawg.io",
            "hasheous.org",
            "upload.wikimedia.org",
            "media.retroachievements.org",
            "retroachievements.org",
            "screenscraper.fr",
            "www.screenscraper.fr",
            "lexaloffle.com",
            "www.lexaloffle.com",
            "images.gog.com",
            "items.gog.com",
            "images.gog-statics.com",
            "cdn.steamgriddb.com",
            "cdn2.steamgriddb.com",
        };

        private static readonly string[] AllowedHostSuffixes =
        {
            ".gog-statics.com",
            ".steamgriddb.com",
            ".screenscraper.fr",
        };

        public static bool IsAllowedHost(string? host)
        {
            if (string.IsNullOrWhiteSpace(host)) return false;
            if (ExactAllowedHosts.Contains(host)) return true;
            foreach (var suffix in AllowedHostSuffixes)
            {
                if (host.EndsWith(suffix, StringComparison.OrdinalIgnoreCase))
                    return true;
            }
            return false;
        }

        public static bool IsAllowedUri(Uri? uri)
        {
            if (uri == null) return false;
            if (!string.Equals(uri.Scheme, "https", StringComparison.OrdinalIgnoreCase)) return false;
            if (uri.AbsolutePath.Contains("..", StringComparison.Ordinal)) return false;
            return IsAllowedHost(uri.Host);
        }

        /// <summary>
        /// Wraps an external HTTPS image URL from an allow-listed metadata host
        /// in the JellyEmu proxy route; returns the input unchanged otherwise.
        /// </summary>
        public static string ToProxiedUrl(string? imageUrl)
        {
            if (string.IsNullOrWhiteSpace(imageUrl)) return imageUrl ?? string.Empty;
            if (imageUrl.StartsWith("/jellyemu/", StringComparison.OrdinalIgnoreCase)) return imageUrl;

            if (!Uri.TryCreate(imageUrl, UriKind.Absolute, out var uri) || !IsAllowedUri(uri))
                return imageUrl;

            return $"/jellyemu/metadata/image?url={Uri.EscapeDataString(imageUrl)}";
        }
    }
}
