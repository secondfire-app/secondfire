#!/usr/bin/env perl
# Makes the volume in /dst equal to the one in /src, which is mounted read-only, and proves it.
# cutover-lib-volumes.mjs runs it in the helper container, which has Perl but no rsync.
#
#   perl - <mode> [name=value ...]      prints one line of JSON
#
#   state   a digest of all that is in /src: any later change to it gives another one
#   plan    counts what a copy would do now, and changes nothing
#   ahead   copies while programs still write to /src. The result is never a finished copy
#   close   copies what is left while nothing writes, and stops unless /dst is equal to /src
#   empty   removes everything from /dst
#
# Reading every file takes minutes, so "ahead" does it early and writes a list in /state. The list
# names each file whose content was read on both sides and found equal, with the inode and the
# change time (ctime) of both. Linux moves the ctime at every change of content, name, owner, mode or
# attribute, and no program can set it back, so a file with the same inode and ctime on both sides
# is still equal. Everything else is copied or read again. Two cases need care:
# - a change right after the file was listed can fall in the same clock tick, so a file that
#   changed in the last seconds before the listing is never written in the list;
# - a program that writes through mapped memory moves the ctime only once until the disk has the
#   data. So "sync" runs first, and the seconds count from before it.
use strict;
use warnings;
no warnings 'recursion';
use POSIX qw(:errno_h);

my ($mode, @settings) = @ARGV;
my %opt = (
    whole => 0,     # 1: trust nothing and copy everything, as for a database
    list  => '',    # name of the list in /state
    trust => 1,     # 0: read every file again, whatever the list says
    jobs  => 1,     # processes that work together
    rest  => 0,     # pause after each piece of work, as a multiple of the time it took
    keep  => 0,     # bytes that must stay free, before and during the copy
    map { split /=/, $_, 2 } @settings
);
my $live = $mode eq 'ahead';
my $list = $opt{list} && !$opt{whole} ? "/state/$opt{list}" : '';
my $tmp  = '/tmp/sync';
my $MARGIN = 2;

my %numbers = (
    x86_64 => {
        statx => 332, llistxattr => 195, lgetxattr => 192, lsetxattr => 189,
        lremovexattr => 198, utimensat => 280, clock_gettime => 228, statfs => 137,
    },
    aarch64 => {
        statx => 291, llistxattr => 12, lgetxattr => 9, lsetxattr => 6,
        lremovexattr => 15, utimensat => 88, clock_gettime => 113, statfs => 43,
    },
);
my $call = $numbers{ (POSIX::uname())[4] } or stop('this kind of processor is not supported');

sub stop { print STDERR "$_[0]\n"; exit 1 }
$SIG{INT} = $SIG{TERM} = sub { stop('interrupted') };

# Time

sub clock {
    my $time = pack 'q2', 0, 0;
    syscall $call->{clock_gettime}, $_[0], $time;
    my ($seconds, $nano) = unpack 'q2', $time;
    return $seconds + $nano / 1e9;
}
sub now { return clock(1) }

my %took = map { $_ => 0 } qw(scan compare copy check sync rest);
my $awake = now();
sub timed {
    my ($what, $work) = @_;
    my ($from, $rested) = (now(), $took{rest});
    my @result = $work->();
    $took{$what} += now() - $from - ($took{rest} - $rested);
    return @result;
}

# Leaves the disk and the processor to the site for a while.
sub breathe {
    return unless $opt{rest};
    my $worked = now() - $awake;
    return if $worked < 0.1;
    select undef, undef, undef, $worked * $opt{rest};
    $took{rest} += $worked * $opt{rest};
    $awake = now();
}

# Whether the disk of the copy has room for this, with what must stay free. A hundredth of the
# inodes stays free too, because the site makes files on the same disk.
sub fits {
    my ($bytes, $files) = @_;
    my ($path, $disk) = ('/dst', "\0" x 256);
    syscall($call->{statfs}, $path, $disk) == 0 or stop("cannot look at the disk of /dst: $!");
    my (undef, $size, undef, undef, $free, $inodes, $free_inodes, undef, undef, $block) = unpack 'q10', $disk;
    return $free * ($block || $size) >= $bytes + $opt{keep}
        && (!$inodes || $free_inodes >= $files + $inodes / 100);
}

my $told = now();
sub progress {
    return if now() - $told < 30;
    $told = now();
    print STDERR "  $_[0]\n";
}

# One line for each entry: path, what a copy must have too, what is of this volume only

sub escape {
    my ($text) = @_;
    $text =~ s/([^!-~]|[%:,=])/sprintf '%%%02x', ord $1/ge;
    return $text;
}
sub unescape {
    my ($text) = @_;
    $text =~ s/%([0-9a-f]{2})/chr hex $1/ge if index($text, '%') >= 0;
    return $text;
}

my $status = "\0" x 256;
my $names  = "\0" x 65536;
my $value  = "\0" x 65536;

# While the site runs, an entry can go away between two looks at it.
sub gone {
    my ($path) = @_;
    return if ($live || $mode eq 'plan') && ($! == ENOENT || $! == ENOTDIR);
    stop("cannot read $path: $!");
}

# The host sets these labels itself, so they are not data of the volume.
my $HOST_LABEL = qr/^security\.(?:selinux|ima|evm)$/;

sub attribute_names {
    my ($path) = @_;
    my $size = syscall $call->{llistxattr}, $path, $names, length $names;
    return if $size < 0 && $! == EOPNOTSUPP;
    if ($size < 0) { gone($path); return }
    return grep { !/$HOST_LABEL/ } sort split /\0/, substr $names, 0, $size;
}

sub attributes {
    my ($path) = @_;
    return join ',', map {
        my $size = syscall $call->{lgetxattr}, $path, $_, $value, length $value;
        gone($path) if $size < 0;
        $size < 0 ? () : escape($_) . '=' . escape(substr $value, 0, $size)
    } attribute_names($path);
}

my %TYPES = (0140 => 's', 0120 => 'l', 0100 => 'f', 0060 => 'b', 0040 => 'd', 0020 => 'c', 0010 => 'p');

# Looks at one entry and writes its line. Returns the names in it when it is a folder.
sub look {
    my ($path, $root, $out, $room, $sum) = @_;
    # lstat() has no nanoseconds: AT_FDCWD, AT_SYMLINK_NOFOLLOW, STATX_BASIC_STATS.
    return gone($path) if syscall($call->{statx}, -100, $path, 0x100, 0x7ff, $status) < 0;
    my ($links, $uid, $gid, $mode, $inode, $size, $blocks, $changed, $changed_nano, $modified,
        $modified_nano, $major, $minor) = unpack 'x16 L3 S x2 Q3 x40 q L x4 q L x4 L2', $status;
    my $type = $TYPES{ $mode >> 9 & 0170 } or stop("unknown kind of file: $path");
    # A socket only exists while a program runs.
    return if $type eq 's' && $root eq '/src';
    my $target = '';
    if ($type eq 'l') {
        $target = readlink $path;
        return gone($path) unless defined $target;
    }
    my $same = join ':', $type, sprintf('%04o', $mode & 07777), $uid, $gid,
        ($type eq 'f' ? $size : 0), sprintf('%d.%09d', $modified, $modified_nano),
        "$major.$minor", attributes($path), escape($target);
    print {$out} escape($path), " $same $inode:$links:",
        sprintf("%d.%09d\n", $changed, $changed_nano);
    print {$room} $blocks * 512, "\n";
    $sum->{entries} += 1;
    if ($type eq 'f') { $sum->{files} += 1; $sum->{bytes} += $size }
    breathe() unless $sum->{entries} % 1000;
    return if $type ne 'd';
    opendir my $folder, $path or return gone($path);
    my @names = sort grep { $_ ne '.' && $_ ne '..' } readdir $folder;
    closedir $folder;
    return map { "$path/$_" } @names;
}

# Writes the list of a volume, folders before what they hold and names in byte order. Several
# processes share the folders, each part goes in a file of its own, and the files are joined in order.
sub scan {
    my ($root, $file) = @_;
    chdir $root or stop("cannot open $root: $!");
    # Each part is a path and whether only the entry itself is meant, not what it holds.
    my @parts = ([ '.', 0 ]);
    for (1 .. 12) {
        last if $opt{jobs} == 1 || @parts > 1000;
        @parts = map {
            my ($path, $alone) = @$_;
            my $folder;
            $alone || -l $path || !-d _ || !opendir($folder, $path)
                ? $_
                : ([ $path, 1 ], map { [ "$path/$_", 0 ] } sort grep { $_ ne '.' && $_ ne '..' } readdir $folder)
        } @parts;
        last unless grep { !$_->[1] } @parts;
    }
    # Whoever is free takes the next piece: a pipe gives each number to one process only.
    my $piece = 1 + int @parts / 2000;
    my $pieces = POSIX::ceil(@parts / $piece);
    pipe my $take, my $give or stop("cannot make a pipe: $!");
    syswrite $give, pack 'L*', 0 .. $pieces - 1;
    close $give;
    my @children;
    for my $job (1 .. $opt{jobs}) {
        my $child = fork // stop("cannot start a process: $!");
        if ($child) { push @children, $child; next }
        my %sum = (files => 0, bytes => 0, entries => 0);
        while (sysread $take, my $number, 4) {
            $number = unpack 'L', $number;
            open my $out, '>', "$file.part$number" or stop("cannot write $file: $!");
            # Apart, because the room that a file takes can change on its own after it was written.
            open my $room, '>', "$file.room.part$number" or stop("cannot write $file: $!");
            my $visit;
            $visit = sub { $visit->($_) for look($_[0], $root, $out, $room, \%sum) };
            for my $part (grep { $_ } @parts[ $number * $piece .. ($number + 1) * $piece - 1 ]) {
                my ($path, $alone) = @$part;
                $alone ? look($path, $root, $out, $room, \%sum) : $visit->($path);
            }
            close $out && close $room or stop("cannot write $file: $!");
        }
        open my $out, '>', "$file.sum$job" or stop("cannot write $file: $!");
        print {$out} join(' ', @sum{qw(files bytes entries)}, $took{rest}), "\n";
        close $out or stop("cannot write $file: $!");
        # Not exit(): the output that waits in memory belongs to the parent.
        POSIX::_exit(0);
    }
    close $take;
    for (@children) { waitpid $_, 0; stop("cannot list $root") if $? }
    my %sum = (files => 0, bytes => 0, entries => 0);
    for my $job (1 .. $opt{jobs}) {
        open my $in, '<', "$file.sum$job" or stop("cannot read $file: $!");
        my ($files, $bytes, $entries, $rest) = split ' ', <$in>;
        $sum{files} += $files;
        $sum{bytes} += $bytes;
        $sum{entries} += $entries;
        $took{rest} = $rest if $opt{rest};
        unlink "$file.sum$job";
    }
    for my $kind ($file, "$file.room") {
        open my $out, '>', $kind or stop("cannot write $kind: $!");
        for my $number (0 .. $pieces - 1) {
            open my $in, '<', "$kind.part$number" or stop("cannot read $kind: $!");
            local $/ = \(1 << 20);
            print {$out} $_ while <$in>;
            unlink "$kind.part$number";
        }
        close $out or stop("cannot write $kind: $!");
    }
    $awake = now();
    return \%sum;
}

# Reads a list, one entry at a time. The order of the keys is the order of scan().
sub reader {
    my ($file, $with_room) = @_;
    my ($in, $room);
    open $in, '<', $file or stop("cannot read $file: $!") if $file;
    open $room, '<', "$file.room" or stop("cannot read $file.room: $!") if $with_room;
    my $next = sub {
        my $line = $in && <$in>;
        return unless defined $line;
        chomp $line;
        my ($name, $same, $own, $copy) = split / /, $line;
        return { name => $name, same => $same, own => $own, copy => $copy, room => $room ? scalar <$room> : 0 };
    };
    my $here = $next->();
    my $read = 0;
    return {
        next => sub {
            breathe() unless ++$read % 1000;
            my $entry = $here;
            $here = $next->() if $here;
            return $entry;
        },
        # The entry of the same name. The ones before it are passed to $skipped.
        find => sub {
            my ($wanted, $skipped) = @_;
            # Almost always both lists go on together, and no name has to be compared by its order.
            while ($here && !($wanted && $here->{name} eq $wanted->{name})) {
                last if $wanted && key($here) gt key($wanted);
                $skipped->($here) if $skipped;
                $here = $next->();
            }
            return unless $here && $wanted && $here->{name} eq $wanted->{name};
            my $entry = $here;
            $here = $next->();
            return $entry;
        },
    };
}

sub path { return $_[0]{path} //= unescape($_[0]{name}) }
sub key  { return $_[0]{key} //= path($_[0]) =~ tr{/}{\0}r }
sub type  { return substr $_[0]{same}, 0, 1 }
sub size  { return (split /:/, $_[0]{same}, 6)[4] }
sub inode { return (split /:/, $_[0]{own}, 2)[0] }
sub links { return (split /:/, $_[0]{own}, 3)[1] }
sub changed { return (split /:/, $_[0]{own})[2] }
sub parent { my ($path) = @_; $path =~ s{/[^/]*\z}{}; return $path }

# Whether the ctime says what the head of this file needs. Others are read in full.
sub known_disk {
    my $kinds = `stat -f -c %T @_`;
    return !grep { !/^(?:ext2\/ext3|xfs|btrfs|zfs|f2fs)$/ } split /\n/, $kinds;
}

# What each entry of /src needs, one letter each:
#   folders  "=" nothing, "m" owner, mode, time or attributes, "n" to be made
#   others   "t" trusted by the list, "e" to be read on both sides, "c" to be copied
sub decide {
    my ($trust) = @_;
    my ($source, $copy, $list) = (reader("$tmp/src"), reader("$tmp/dst"), reader($trust));
    my ($needs, @linked, %source_inode, %copy_inode) = ('');
    my $extra = sub { $copy_inode{ inode($_[0]) } = 1 if type($_[0]) ne 'd' && links($_[0]) > 1 };
    while (my $entry = $source->{next}->()) {
        my $there = $copy->{find}->($entry, $extra);
        my $known = $list->{find}->($entry);
        my $equal = $there && !$opt{whole} && $there->{same} eq $entry->{same};
        my $need;
        if (type($entry) eq 'd') {
            $need = !$there || type($there) ne 'd' ? 'n' : $equal ? '=' : 'm';
        } else {
            my $trusted = $equal && $known && $known->{same} eq $entry->{same}
                && $known->{own} eq $entry->{own} && $known->{copy} eq $there->{own};
            my $linked = links($entry) > 1 || $there && type($there) ne 'd' && links($there) > 1;
            $need = !$equal ? 'c'
                : $trusted ? 't'
                : $linked ? 'c' : 'e';
            push @linked, [ length $needs, inode($entry), $there ? inode($there) : '' ] if $linked;
        }
        $needs .= $need;
    }
    $copy->{find}->(undef, $extra);
    # The names of one file are copied together or not at all.
    for (my $again = 1; $again;) {
        $again = 0;
        for my $name (@linked) {
            my ($at, $from, $to) = @$name;
            my $copied = substr($needs, $at, 1) eq 'c';
            next unless $copied || $source_inode{$from} || $copy_inode{$to};
            $again = 1 unless $copied && $source_inode{$from} && ($to eq '' || $copy_inode{$to});
            substr($needs, $at, 1) = 'c';
            $source_inode{$from} = 1;
            $copy_inode{$to} = 1 if $to ne '';
        }
    }
    return $needs;
}

# The work that the letters ask for.
sub work {
    my ($needs) = @_;
    my %work = (copy => [], check => [], remove => [], make => [], room => 0, freed => 0, bytes => 0);
    my ($source, $copy, $at) = (reader("$tmp/src", 1), reader("$tmp/dst", 1), 0);
    my $remove = sub { push @{ $work{remove} }, path($_[0]); $work{freed} += $_[0]{room} };
    while (my $entry = $source->{next}->()) {
        my $there = $copy->{find}->($entry, $remove);
        my $need = substr $needs, $at++, 1;
        next if $need eq '=' || $need eq 'm' || $need eq 't';
        my $file = [ path($entry), size($entry), links($entry) > 1 ? inode($entry) : '', type($entry) eq 'f' ];
        $remove->($there) if $there && ($need eq 'c' || $need eq 'n');
        push @{ $work{make} }, path($entry) if $need eq 'n';
        if ($need eq 'c') {
            push @{ $work{copy} }, $file;
            $work{room} += $entry->{room};
            $work{bytes} += $file->[1];
        }
        # Of links, pipes and devices the list says everything: there is no content to read.
        if ($need eq 'e' && $file->[3]) {
            push @{ $work{check} }, [ @$file, $there->{own} ];
            $work{bytes} += $file->[1];
        }
    }
    $copy->{find}->(undef, $remove);
    return \%work;
}

# Splits files into pieces. The names of one file stay in one piece, so that tar links them.
sub pieces {
    my (@pieces, %of_inode, $open, $bytes);
    for my $file (@_) {
        my ($path, $size, $inode) = @$file;
        if ($inode ne '' && $of_inode{$inode}) {
            push @{ $of_inode{$inode} }, $file;
            next;
        }
        if (!$open || @$open >= 500 || $bytes + $size > 64 << 20) {
            push @pieces, $open = [];
            $bytes = 0;
        }
        push @$open, $file;
        $bytes += $size;
        $of_inode{$inode} = $open if $inode ne '';
    }
    return @pieces;
}

# Runs a script on every piece, with its paths in the file $1. $begin sees each piece before, with the
# ones that still run, and $done looks at each result.
sub run {
    my ($what, $script, $begin, $done, @files) = @_;
    my (%running, $count, $finished);
    my @pieces = pieces(@files);
    my $total = @files;
    my $wait = sub {
        my $child = waitpid -1, 0;
        return unless $running{$child};
        my ($file, $piece) = @{ delete $running{$child} };
        $done->($file, $piece, $? >> 8 || $?);
        unlink glob "$file*";
        $finished += @$piece;
        progress("$what $finished of $total files");
        breathe();
    };
    while (my $piece = shift @pieces) {
        my $file = "$tmp/piece" . ++$count;
        open my $out, '>', $file or stop("cannot write $file: $!");
        print {$out} "$_->[0]\0" for @$piece;
        close $out or stop("cannot write $file: $!");
        $begin->($piece, map { $_->[1] } values %running);
        $awake = now() unless %running;
        my $child = fork // stop("cannot start a process: $!");
        if (!$child) {
            $SIG{INT} = $SIG{TERM} = 'DEFAULT';
            exec 'bash', '-uc', $script, 'bash', $file;
            exit 127;
        }
        $running{$child} = [ $file, $piece ];
        $wait->() while keys %running >= $opt{jobs};
    }
    $wait->() while %running;
}

my $KEEP = "--numeric-owner --acls --xattrs --xattrs-include='*' --xattrs-exclude='security.selinux'";
my $COPY = <<"SCRIPT";
tar -C /src --format=posix --sparse $KEEP --no-recursion --null -T "\$1" -cf - 2>"\$1.read" |
  tar -C /dst $KEEP -xpf -
status=("\${PIPESTATUS[\@]}")
[ "\${status[1]}" = 0 ] || exit 2
[ "\${status[0]}" = 0 ] || exit 3
SCRIPT
# Other programs use the same disk, and files grow after they were listed.
sub still_fits {
    my ($bytes, $files, %seen) = (0, 0);
    for my $file (map { @$_ } @_) {
        my ($inode, $blocks) = (lstat "/src/$file->[0]")[1, 12];
        next if !defined $inode || $seen{$inode}++;
        $bytes += $blocks * 512;
        $files += 1;
    }
    fits($bytes, $files) or stop('No space left for the copy: the disk filled up in the meantime');
}
sub copy_files {
    run('copied', $COPY, \&still_fits, sub {
        my ($file, undef, $status) = @_;
        return if $status == 0;
        # While the site runs, files change and go away: the check finds out which.
        return if $status == 3 && $live;
        system "cat '$file.read' >&2" if -s "$file.read";
        stop('the copy failed');
    }, @_);
}

# Reads files on both sides and returns those that are not equal.
my $CHECK = <<'SCRIPT';
cd /src; xargs -0r sha256sum -z -- <"$1" >"$1.src" 2>"$1.read"
cd /dst; xargs -0r sha256sum -z -- <"$1" >"$1.dst" 2>>"$1.read"
SCRIPT
sub check_files {
    my @different;
    run('checked', $CHECK, sub { }, sub {
        my ($file, $piece) = @_;
        my @sums = map {
            open my $in, '<', "$file.$_" or stop("cannot read $file.$_: $!");
            local $/ = "\0";
            my %sums;
            while (defined(my $line = <$in>)) {
                chomp $line;
                $sums{ substr $line, 66 } = substr $line, 0, 64;
            }
            \%sums;
        } qw(src dst);
        for my $entry (@$piece) {
            my ($left, $right) = map { $_->{ $entry->[0] } } @sums;
            push @different, $entry unless defined $left && defined $right && $left eq $right;
        }
    }, @_);
    return @different;
}

# Gives a folder of the copy what the line of the original says. Files get it from tar.
sub dress {
    my ($path, $same) = @_;
    my (undef, $mode, $uid, $gid, undef, $modified, undef, $attributes) = split /:/, $same;
    my %wanted = map { map { unescape($_) } split /=/, $_, 2 } split /,/, $attributes;
    chown $uid, $gid, $path or stop("cannot change the owner of $path: $!");
    chmod oct $mode, $path or stop("cannot change the mode of $path: $!");
    for (attribute_names($path)) {
        next if exists $wanted{$_};
        syscall($call->{lremovexattr}, $path, $_) == 0 or stop("cannot remove $_ of $path: $!");
    }
    for (sort keys %wanted) {
        my ($name, $data) = ($_, $wanted{$_});
        syscall($call->{lsetxattr}, $path, $name, $data, length $data, 0) == 0
            or stop("cannot set $name of $path: $!");
    }
    my ($seconds, $nano) = split /\./, $modified;
    # The time of the last reading stays as it is: UTIME_OMIT.
    my $times = pack 'q4', 0, (1 << 30) - 2, $seconds, $nano;
    syscall($call->{utimensat}, -100, $path, $times, 0) == 0
        or stop("cannot set the time of $path: $!");
}

sub apply {
    my ($needs, $work) = @_;
    chdir '/dst' or stop("cannot open /dst: $!");
    my (%touched, $removed);
    # Backwards, so that a folder is empty when its turn comes.
    for my $path (reverse @{ $work->{remove} }) {
        breathe() unless ++$removed % 100;
        next if $path eq '.';
        $touched{ parent($path) } = 1;
        unlink $path or rmdir $path or stop("cannot remove $path: $!");
    }
    for my $path (@{ $work->{make} }) {
        $touched{ parent($path) } = 1;
        mkdir $path, 0700 or stop("cannot make $path: $!");
    }
    $touched{ parent($_->[0]) } = 1 for @{ $work->{copy} };
    copy_files(@{ $work->{copy} });
    chdir '/dst' or stop("cannot open /dst: $!");
    my ($source, $at) = (reader("$tmp/src"), 0);
    while (my $entry = $source->{next}->()) {
        my $need = substr $needs, $at++, 1;
        next if type($entry) ne 'd';
        dress(path($entry), $entry->{same}) if $need ne '=' || $touched{ path($entry) };
    }
}

# Compares the two volumes entry by entry, and writes the list of what is proven equal.
sub prove {
    my ($needs, $trust, $different, $checked, $before) = @_;
    my ($source, $copy, $trusted) = (reader("$tmp/src"), reader("$tmp/dst"), reader($trust));
    my ($at, $later, $listed, @wrong, %to, %from) = (0, 0, 0);
    my $wrong = sub { push @wrong, path($_[0]) . " $_[1]" if @wrong < 5; $later += 1 };
    my $left = sub { $wrong->($_[0], 'is only in the copy') };
    my $settled = clock(0) - $MARGIN;
    my $out;
    if ($list) { open $out, '>', "$list.next" or stop("cannot write $list.next: $!") }
    while (my $entry = $source->{next}->()) {
        my $there = $copy->{find}->($entry, $left);
        my $known = $trusted->{find}->($entry);
        my $need = substr $needs, $at++, 1;
        my $folder = type($entry) eq 'd';
        # The site changes folders all the time, and the last copy looks at every one again.
        next if $folder && $live;
        if (!$there) { $wrong->($entry, 'is missing in the copy'); next }
        if ($there->{same} ne $entry->{same}) { $wrong->($entry, 'has other properties in the copy'); next }
        next if $folder;
        my $path = $need eq 't' ? '' : path($entry);
        if ($different->{$path}) { $wrong->($entry, 'has another content in the copy'); next }
        my $own = $need eq 't' ? $known->{copy} : $need eq 'e' ? $checked->{$path} // $there->{own} : $there->{own};
        if ($own ne $there->{own}) { $wrong->($entry, 'was changed in the copy'); next }
        if (links($entry) > 1 || links($there) > 1) {
            my ($one, $other) = (inode($entry), inode($there));
            if (($to{$one} //= $other) ne $other || ($from{$other} //= $one) ne $one) {
                $wrong->($entry, 'is linked to other names in the copy');
                next;
            }
        }
        next if !$out;
        if (changed($entry) >= $before - $MARGIN || changed($there) >= $settled) { $later += 1 if $live; next }
        print {$out} "$entry->{name} $entry->{same} $entry->{own} $there->{own}\n";
        $listed += 1;
    }
    $copy->{find}->(undef, $left);
    if ($out) { close $out or stop("cannot write $list.next: $!") }
    stop("the copy is not identical:\n- " . join "\n- ", @wrong) if @wrong && !$live;
    if ($out) {
        system('sync', "$list.next") == 0 or stop('cannot save the list');
        rename "$list.next", $list or stop("cannot save the list: $!");
    }
    return ($later, $listed);
}

# Removes what is in a folder.
my $emptied = 0;
sub clear {
    my ($path) = @_;
    opendir my $folder, $path or stop("cannot open $path: $!");
    my @names = grep { $_ ne '.' && $_ ne '..' } readdir $folder;
    closedir $folder;
    for my $entry (map { "$path/$_" } @names) {
        my $inside = !-l $entry && -d _;
        clear($entry) if $inside;
        ($inside ? rmdir $entry : unlink $entry) or stop("cannot remove $entry: $!");
        breathe() unless ++$emptied % 100;
    }
}

sub flush { system('sync', '-f', $_[0]) == 0 or stop("cannot write $_[0] to the disk") }

sub report {
    my (%values) = @_;
    $values{"${_}Seconds"} = sprintf '%.1f', $took{$_} for keys %took;
    print '{', join(',', map { my $v = $values{$_}; "\"$_\":" . ($v =~ /^-?\d+(?:\.\d+)?\z/ ? $v : "\"$v\"") } sort keys %values), "}\n";
    exit 0;
}

sub digest { my ($sum) = split / /, `sha256sum $tmp/src`; $sum && $? == 0 or stop('cannot read the list'); return $sum }

mkdir $tmp or stop("cannot make $tmp: $!");
stop("unknown mode: $mode") unless $mode =~ /^(?:state|plan|ahead|close|empty)$/;
if ($mode eq 'empty') { clear('/dst'); report(entries => $emptied) }
my $before = clock(0);
flush('/src') if $mode ne 'plan';
my ($total) = timed(scan => sub { scan('/src', "$tmp/src") });
report(state => digest(), %$total) if $mode eq 'state';

# In a plan the volume may not exist yet: then it is an empty folder of the container.
my $new = $mode eq 'plan' && !-d '/dst';
mkdir '/dst' if $new;
timed(scan => sub { scan('/dst', "$tmp/dst") });
my $disk = known_disk('/src', $new ? () : '/dst');
my $trust = $list && $opt{trust} && -e $list && ($disk || $mode eq 'plan') ? $list : '';
my ($needs) = timed(compare => sub { decide($trust) });
my ($work) = timed(compare => sub { work($needs) });
my %counts = (
    %$total,
    copyFiles   => scalar @{ $work->{copy} },
    checkFiles  => scalar @{ $work->{check} },
    workBytes   => $work->{bytes},
    removeFiles => scalar @{ $work->{remove} },
    roomBytes   => $work->{room},
    freedBytes  => $work->{freed},
    knownDisk   => $disk ? 1 : 0,
);
report(%counts) if $mode eq 'plan';

fits($work->{room} - $work->{freed}, @{ $work->{copy} } + @{ $work->{make} } - @{ $work->{remove} })
    or stop('No space left for the copy: not enough free space on the Docker disk');

# First what may be equal already: a file that is not is copied like the others.
my %checked = map { $_->[0] => $_->[4] } @{ $work->{check} };
my ($at, %again) = (0);
timed(check => sub { $again{ $_->[0] } = 1 for check_files(@{ $work->{check} }) });
if (%again) {
    my $source = reader("$tmp/src");
    while (my $entry = $source->{next}->()) {
        substr($needs, $at, 1) = 'c' if $again{ path($entry) };
        $at += 1;
    }
    push @{ $work->{copy} }, grep { $again{ $_->[0] } } @{ $work->{check} };
    push @{ $work->{remove} }, sort keys %again;
}

timed(copy => sub { apply($needs, $work) });
timed(sync => sub { flush('/dst') });
# So that a later change of the copy cannot fall in the same tick as the copy itself.
sleep $MARGIN + 1 if $live && @{ $work->{copy} };
timed(scan => sub { scan('/dst', "$tmp/dst") });
my %different;
timed(check => sub { $different{ $_->[0] } = 1 for check_files(grep { $_->[3] } @{ $work->{copy} }) });
if (!$live) {
    # Nothing may have written to the original in the meantime.
    timed(scan => sub { scan('/src', "$tmp/again") });
    system('cmp', '-s', "$tmp/src", "$tmp/again") == 0 or stop('the original changed during the copy');
}
my ($later, $listed) = timed(compare => sub { prove($needs, $trust, \%different, \%checked, $before) });
unlink "/state/$opt{list}" if $opt{whole} && $opt{list};
report(
    %counts,
    copyFiles => scalar @{ $work->{copy} },
    later     => $later,
    listed    => $listed,
    $live ? () : (state => digest()),
);
