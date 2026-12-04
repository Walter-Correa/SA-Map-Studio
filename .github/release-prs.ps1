# Writes the "Pull requests merged" block of the release notes: every pull request merged into the base branch
# since the previous release, as "Title by @author in #number". GitHub shows everyone mentioned with @ in a release
# body in the Contributors section of that release, so the authors of these pull requests appear there.
# Prints nothing when no pull request was merged (or when there is no previous release to compare with).
# Uses GH_TOKEN when set; without it the public API allows 60 requests per hour, enough for a local test.
param(
    [Parameter(Mandatory)] [string] $Repo,     # owner/name
    [Parameter(Mandatory)] [string] $Tag,      # tag of the release being published (left out when looking for the previous one)
    [Parameter(Mandatory)] [string] $Target,   # commit the release points to
    [string] $Base = 'main',                   # branch the pull requests were merged into
    [string] $Previous = ''                    # tag of the previous release; the latest published one when empty
)
$ErrorActionPreference = 'Stop'

$headers = @{ Accept = 'application/vnd.github+json'; 'X-GitHub-Api-Version' = '2022-11-28'; 'User-Agent' = 'release-notes' }
if ($env:GH_TOKEN) { $headers.Authorization = "Bearer $env:GH_TOKEN" }
# Invoke-RestMethod hands a JSON list over as a single object: ForEach-Object sends its items one by one
function Get-Api([string] $path) { Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/$path" | ForEach-Object { $_ } }

if (-not $Previous) {
    $last = @(Get-Api "repos/$Repo/releases?per_page=100") |
        Where-Object { -not $_.draft -and -not $_.prerelease -and $_.tag_name -ne $Tag } |
        Sort-Object { [datetime] $_.published_at } -Descending | Select-Object -First 1
    if (-not $last) { return }
    $Previous = $last.tag_name
}

# Commits of the release (the comparison comes in pages of up to 100 commits)
$shas = @()
$page = 1
do {
    $cmp = Get-Api "repos/$Repo/compare/$Previous...$Target`?per_page=100&page=$page"
    $shas += @($cmp.commits | ForEach-Object { $_.sha })
    $page++
} while ($cmp.commits.Count -gt 0 -and $shas.Count -lt $cmp.total_commits)

# Pull requests that brought those commits (also the ones merged by pushing the merge, which GitHub marks as merged too)
$prs = @{}
foreach ($sha in $shas) {
    foreach ($pr in @(Get-Api "repos/$Repo/commits/$sha/pulls")) {
        if ($pr.merged_at -and $pr.base.ref -eq $Base) { $prs[[string] $pr.number] = $pr }
    }
}
if (-not $prs.Count) { return }

$lines = $prs.Values | Sort-Object { [datetime] $_.merged_at } |
    ForEach-Object { "* $($_.title.Trim()) by @$($_.user.login) in #$($_.number)" }
(@('<details open>', '<summary><h2>Pull requests merged</h2></summary>', '') + $lines + @('', '</details>')) -join "`n"
