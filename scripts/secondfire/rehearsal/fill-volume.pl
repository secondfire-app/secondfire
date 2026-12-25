#!/usr/bin/env perl
# Fills the current folder with invented files shaped like those of real bot computers: many small
# ones in node_modules and in the store of pnpm, browser profiles, and some large ones. Or changes
# some of them, as programs do between two copies.
#
#   perl - fill <scale> [<weight>] scale 1 makes about 424,000 files and 9.5 GB, and the weight
#                                  is the scale of the bytes, when it is another one
#   perl - change <number> <word>  the word makes every round different
use strict;
use warnings;

my ($what, $amount, $word) = @ARGV;
my $JOBS = 4;
open my $random, '<', '/dev/urandom' or die $!;
read $random, my $noise, 8 << 20;

# name, files, bytes, files in a folder, share of the bytes in a few large files
my @KINDS = (
    [ 'homes/bot/work/node_modules',              220_855, 2_210e6, 9,   0 ],
    [ 'homes/bot/.local/share/pnpm/store/v10',    149_282, 1_830e6, 580, 0 ],
    [ 'homes/bot/.config/chromium/Default',       14_850,  2_703e6, 60,  0.4 ],
    [ 'homes/bot/files',                          31_030,  2_024e6, 25,  0.5 ],
    [ 'web/assets',                               7_968,   759e6,   200, 0.2 ],
);

sub folders {
    my ($path) = @_;
    my $made = '';
    for (split m{/}, $path) { $made .= $made eq '' ? $_ : "/$_"; mkdir $made }
}
sub put {
    my ($path, $size, $mode) = @_;
    open my $out, $mode // '>', $path or die "$path: $!";
    # Every file is different, so that a copy in the wrong place shows.
    my $text = "$path $$ " . rand() . "\n";
    $size -= length $text;
    print {$out} $text;
    while ($size > 0) {
        my $from = int rand 4 << 20;
        my $part = $size < 4 << 20 ? $size : 4 << 20;
        print {$out} substr $noise, $from, $part;
        $size -= $part;
    }
    close $out or die "$path: $!";
}
sub together {
    my ($work) = @_;
    my @children;
    for my $job (0 .. $JOBS - 1) {
        my $child = fork // die $!;
        if (!$child) { srand($job + time); $work->($job); exit 0 }
        push @children, $child;
    }
    for (@children) { waitpid $_, 0; die "a part failed\n" if $? }
}

if ($what eq 'fill') {
    for my $kind (@KINDS) {
        my ($root, $files, $bytes, $width, $large) = @$kind;
        $files = int $files * $amount;
        $bytes *= $word // $amount;
        folders($root);
        # Eight large files, then the rest with sizes from almost nothing to some times the average.
        if ($large) { put("$root/large$_", int $bytes * $large / 8) for 1 .. 8 }
        my $average = $bytes * (1 - $large) / $files;
        together(sub {
            my ($job) = @_;
            for (my $i = $job; $i < $files; $i += $JOBS) {
                my $folder = int $i / $width;
                my $path = join '/', $root, 'p' . $folder % 97, "lib$folder";
                folders($path) unless -d $path;
                # The mean of a cube of a random number is one fourth.
                put("$path/file$i.js", 1 + int 4 * $average * rand() ** 3);
            }
        });
    }
    symlink "../files/large1", "homes/bot/work/link$_" for 1 .. 255;
    system 'chown', '-R', '1000:1000', 'homes';
} else {
    my @all;
    open my $names, '-|', 'find', 'homes', 'web', '-type', 'f', '-name', 'file*', '-print0' or die $!;
    { local $/ = "\0"; while (<$names>) { chomp; push @all, $_ } }
    die "too few files\n" if @all < $amount;
    my $step = @all / $amount;
    together(sub {
        my ($job) = @_;
        for (my $i = $job; $i < $amount; $i += $JOBS) {
            my $path = $all[ int $i * $step ];
            my $kind = $i % 20;
            my ($size, $modified) = (stat $path)[7, 9];
            if ($kind < 9) { put($path, int rand 30_000) }                                # written again
            elsif ($kind < 12) { put($path, 200, '>>') }                                  # longer
            elsif ($kind == 12) { put($path, $size); utime $modified, $modified, $path }  # hidden change
            elsif ($kind == 13) { rename $path, "$path.$word.moved" }
            elsif ($kind < 17) { unlink $path }
            else { put("$path.$word.new", int rand 30_000) }
        }
    });
}
