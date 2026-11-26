// Install media of s390x VMs: tape drives with an AWSTAPE image, and the network boot of an
// installer from an .ins file. CD/DVD drives only exist on the virtio machine.

Ext.define('PVE.qemu.S390xMedia', {
    singleton: true,

    maxTapes: 4,

    isTapeImage: (volid) => !!volid?.match(/\.aws$/i),

    // an .ins (or z/VM exec) URL, which must not contain characters of the property string
    urlRegex: /^https?:\/\/[^\s,;]+$/,

    tapeIdents: [
        ['__default__', `${Proxmox.Utils.defaultText} (3590)`],
        ...[
            '3410',
            '3411',
            '3420',
            '3422',
            '3430',
            '3480',
            '3490',
            '3590',
            '8809',
            '9347',
            '9348',
        ].map((ident) => [ident, ident]),
    ],

    defaultTapeDevno: (key) => {
        let index = parseInt(key.replace(/^tape/, ''), 10) || 0;
        return `0.0.${(0x580 + index).toString(16).padStart(4, '0')}`;
    },

    // "0.0.0580, 3590, local:iso/SYSTEM.AWS": address first, then the drive type and the medium,
    // like the DASDs and 3270 terminals. Media still to import (guest import) show their file name.
    // 'key' (tapeN) gives the address of a drive without one.
    renderTape: function (value, key) {
        let tape = PVE.Parser.parsePropertyString(value ?? '', 'file');
        let medium = tape.file === 'none' ? gettext('empty') : tape.file;
        if (tape.file !== 'none' && PVE.qemu.S390xTape.isWritable(tape)) {
            medium += ` (${gettext('writable')})`;
        }
        if (tape['import-from']) {
            medium = tape['import-from'].replace(/^.*\//, '');
        }
        let devno = tape.devno ?? (key ? PVE.qemu.S390xMedia.defaultTapeDevno(key) : undefined);
        let ident = tape.ident ?? '3590'; // qemu-mod's default drive type
        return Ext.htmlEncode([devno, ident, medium].filter((part) => !!part).join(', '));
    },

    renderNetboot: function (value) {
        let netboot = PVE.Parser.parsePropertyString(value ?? '', 'url');
        let text = netboot.url ?? '';
        if (!netboot.kernel) {
            text += ` (${gettext('not fetched')})`;
        }
        if (PVE.Parser.parseBoolean(netboot.once, true)) {
            text += ` (${gettext('once')})`;
        }
        return Ext.htmlEncode(text);
    },
});

Ext.define('PVE.qemu.TapeInputPanel', {
    extend: 'Proxmox.panel.InputPanel',
    alias: 'widget.pveQemuTapeInputPanel',

    onlineHelp: 'qm_virtual_machines_settings',

    confid: undefined,

    viewModel: {
        data: {
            mediaType: 'image',
            ident: '__default__',
            canWrite: false,
        },
        formulas: {
            isImage: (get) => get('mediaType') === 'image',
            isNew: (get) => get('mediaType') === 'new',
            hasMedium: (get) => get('mediaType') !== 'none',
            blockLimit: (get) => PVE.qemu.S390xTape.maxBlocks(get('ident')),
        },
    },

    // the volume ID of a new tape, created before the config is changed (see PVE.qemu.TapeEdit)
    newTapeVolid: undefined,

    // { storage, filename } of the new tape to create, if that medium is selected
    getNewTape: function () {
        let me = this;
        if (me.getViewModel().get('mediaType') !== 'new') {
            return undefined;
        }
        return me.down('pveTapeCreateFields').getTape();
    },

    onGetValues: function (values) {
        let me = this;
        let confid = me.confid || values.confid;
        let file = 'none';
        if (values.mediaType === 'image') {
            file = values.tapeimage;
        } else if (values.mediaType === 'new') {
            file = me.newTapeVolid;
        }
        let tape = { file };
        if (values.devno) {
            tape.devno = values.devno;
        }
        if (values.ident && values.ident !== '__default__') {
            tape.ident = values.ident;
        }
        // an empty drive too: the tapes loaded into it are writable. Without the privilege to
        // change it (field disabled), the write access stays.
        if (values.rw ?? me.currentRw) {
            tape.rw = 1;
        }
        // the volume limits of the drive, empty = the default
        // a size that is no whole MiB stays exact while its rounded field is not changed
        let original = PVE.qemu.S390xTape.sizesInBytes(me.originalSizes ?? {});
        for (const key of ['capacity', 'eot-margin']) {
            if (!values[key]) {
                continue;
            }
            let unchanged =
                original[key] !== undefined &&
                parseInt(values[key], 10) === PVE.qemu.S390xTape.parseSizeMiB(original[key]);
            tape[key] = unchanged ? original[key] : PVE.qemu.S390xTape.printSize(values[key]);
        }
        for (const key of ['max-blocks', 'eot-margin-blocks']) {
            if (values[key]) {
                tape[key] = values[key];
            }
        }
        return { [confid]: PVE.Parser.printPropertyString(tape, 'file') };
    },

    setVMConfig: function (vmconfig) {
        let me = this;
        if (me.confid) {
            return;
        }
        let free;
        for (let i = 0; i < PVE.qemu.S390xMedia.maxTapes; i++) {
            if (!vmconfig[`tape${i}`]) {
                free = `tape${i}`;
                break;
            }
        }
        let field = me.down('field[name=confid]');
        if (free) {
            field.setValue(free);
            me.down('pveCcwDevnoField').setConfId(free);
        } else {
            field.markInvalid(gettext('All tape drives are in use'));
        }
    },

    setTape: function (value) {
        let me = this;
        let tape = PVE.Parser.parsePropertyString(value, 'file');
        let loaded = tape.file !== 'none';
        me.currentRw = PVE.qemu.S390xTape.isWritable(tape);
        me.originalSizes = { capacity: tape.capacity, 'eot-margin': tape['eot-margin'] };
        let values = {
            mediaType: loaded ? 'image' : 'none',
            tapeimage: loaded ? tape.file : undefined,
            rw: PVE.qemu.S390xTape.isWritable(tape),
            // without one, the drive has the default address of its index
            devno: tape.devno ?? PVE.qemu.S390xMedia.defaultTapeDevno(me.confid),
            ident: tape.ident ?? '__default__',
            'max-blocks': tape['max-blocks'],
            'eot-margin-blocks': tape['eot-margin-blocks'],
        };
        for (const key of ['capacity', 'eot-margin']) {
            values[key] = PVE.qemu.S390xTape.parseSizeMiB(tape[key]);
        }
        me.setValues(values);
    },

    initComponent: function () {
        let me = this;
        let caps = Ext.state.Manager.get('GuiCap');

        // the radio buttons of the media switch the fields
        let mediaRadio = (inputValue, boxLabel, extra) => ({
            xtype: 'radiofield',
            name: 'mediaType',
            inputValue,
            boxLabel,
            listeners: {
                change: (field, value) => {
                    if (value) {
                        me.getViewModel().set('mediaType', inputValue);
                        me.getViewModel().notify();
                        if (inputValue === 'new') {
                            // a new tape is for the guest to write to
                            me.down('field[name=rw]').setValue(true);
                        }
                    }
                },
            },
            ...extra,
        });

        let items = [];
        if (!me.confid) {
            items.push({
                xtype: 'displayfield',
                name: 'confid',
                fieldLabel: gettext('Tape Drive'),
                submitValue: true,
                allowBlank: false,
            });
        }
        items.push(
            mediaRadio('image', gettext('Use tape image file (AWSTAPE)'), { checked: true }),
            {
                xtype: 'pveIsoSelector',
                name: 'tapeimage',
                nodename: me.nodename,
                fileFilter: (rec) => PVE.qemu.S390xMedia.isTapeImage(rec.data.volid),
                fileLabel: gettext('Tape image'),
                tapeImages: true,
                bind: {
                    disabled: '{!isImage}',
                    hidden: '{!isImage}',
                },
            },
            mediaRadio('new', gettext('Create a new tape (scratch tape)'), {
                // like an upload of a tape image
                disabled: !caps.storage['Datastore.AllocateTemplate'],
            }),
            {
                xtype: 'pveTapeCreateFields',
                nodename: me.nodename,
                labelAlign: 'right',
                hidden: true,
                disabled: true,
                bind: {
                    disabled: '{!isNew}',
                    hidden: '{!isNew}',
                },
            },
            mediaRadio('none', gettext('Empty drive')),
            {
                xtype: 'proxmoxcheckbox',
                name: 'rw',
                fieldLabel: gettext('Writable'),
                boxLabel: gettext('The guest can write to the tape'),
                uncheckedValue: 0,
                bind: {
                    disabled: '{!canWrite}',
                },
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'The write access of the drive, also when it is empty: it applies to the tapes loaded into it. A tape image is shared content of its storage: only one running VM can have it loaded while it is writable. Needs the privilege to upload to the storage.',
                    ),
                },
            },
            {
                xtype: 'pveCcwDevnoField',
                name: 'devno',
                kind: 'tape',
                confid: me.confid,
                nodename: me.nodename,
                autoSuggest: !me.confid, // an existing drive shows its address
            },
        );

        me.items = items;

        // The volume limits: empty is the default of the drive, the largest volume it can
        // address (only the room on the storage limits the size then).
        let checkLimits = () => me.query('field[isTapeLimit]').forEach((f) => f.validate());
        let limitField = (config) => ({
            xtype: 'proxmoxintegerfield',
            isTapeLimit: true,
            labelWidth: 140,
            minValue: 1,
            allowBlank: true,
            deleteEmpty: false,
            listeners: {
                change: checkLimits,
            },
            ...config,
        });
        let effectiveBlockLimit = () => {
            let maxBlocks = parseInt(me.down('field[name=max-blocks]').getValue(), 10);
            return maxBlocks || me.getViewModel().get('blockLimit');
        };

        me.advancedItems = [
            {
                xtype: 'proxmoxKVComboBox',
                name: 'ident',
                fieldLabel: gettext('Drive type'),
                labelWidth: 140,
                value: '__default__',
                deleteEmpty: false,
                comboItems: PVE.qemu.S390xMedia.tapeIdents,
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'The tape drive type reported to the guest. Some guests select their tape driver by it. The commands are those of a 3590 in any case.',
                    ),
                },
                listeners: {
                    change: (field, value) => {
                        me.getViewModel().set('ident', value);
                        me.getViewModel().notify();
                        checkLimits();
                    },
                },
            },
            limitField({
                name: 'capacity',
                fieldLabel: gettext('Capacity') + ' (MiB)',
                emptyText: gettext('Unlimited'),
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'The most AWS data the tape holds, like the length of a real cartridge. Default: unlimited, only the room on the storage limits it (a full storage ends a write with an error, without warning).',
                    ),
                },
            }),
            limitField({
                name: 'max-blocks',
                fieldLabel: gettext('Max. blocks'),
                bind: {
                    emptyText: '{blockLimit}',
                    maxValue: '{blockLimit}',
                },
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'The most blocks and tape marks on the tape. Default and maximum: what the block ID of the drive type can number, 4294967295 (32 bits), 4194303 for 3480 and 3490 (22 bits).',
                    ),
                },
            }),
            limitField({
                name: 'eot-margin',
                fieldLabel: gettext('EOT margin') + ' (MiB)',
                emptyText: gettext('Default'),
                validator: function (value) {
                    let capacity = parseInt(me.down('field[name=capacity]').getValue(), 10);
                    if (value && !(capacity > parseInt(value, 10))) {
                        return gettext('Needs a larger capacity');
                    }
                    return true;
                },
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'Logical end of tape (the early warning of a real cartridge) is reported this much before the capacity is reached: the guest then writes its trailer labels and continues on another tape. Only with a capacity. Default: 128 MiB, at most an eighth of the capacity.',
                    ),
                },
            }),
            limitField({
                name: 'eot-margin-blocks',
                fieldLabel: gettext('EOT margin (blocks)'),
                emptyText: gettext('Default'),
                validator: function (value) {
                    if (value && parseInt(value, 10) >= effectiveBlockLimit()) {
                        return Ext.String.format(
                            gettext('Must be below the {0}-block limit'),
                            effectiveBlockLimit(),
                        );
                    }
                    return true;
                },
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'Logical end of tape is also reported this many blocks before the block limit. Default: 8192 blocks, at most an eighth of the limit.',
                    ),
                },
            }),
            {
                xtype: 'displayfield',
                userCls: 'pmx-hint',
                value: gettext(
                    'The tape and its write access can be changed while the VM runs (the tape is remounted in the guest), the other settings apply at the next start.',
                ),
            },
        ];

        me.callParent();

        me.getViewModel().set('canWrite', PVE.qemu.S390xTape.canWrite());
    },
});

Ext.define('PVE.qemu.TapeEdit', {
    extend: 'Proxmox.window.Edit',

    backgroundDelay: 5,
    width: 500,

    // A new tape is created first (a task), then the drive gets it. If the config change fails,
    // the new tape stays on the storage and is not created again when the dialog is submitted
    // once more.
    submit: function () {
        let me = this;
        let ipanel = me.down('pveQemuTapeInputPanel');
        let newTape = ipanel.getNewTape();
        let submitConfig = () => Proxmox.window.Edit.prototype.submit.call(me);
        if (!newTape) {
            submitConfig();
            return;
        }
        let volid = `${newTape.storage}:iso/${newTape.filename}`;
        if (ipanel.newTapeVolid === volid) {
            submitConfig();
            return;
        }
        me.mask(gettext('Creating tape') + '…');
        PVE.qemu.S390xTape.createTape({
            nodename: me.pveSelNode.data.node,
            ...newTape,
            success: (created) => {
                me.unmask();
                ipanel.newTapeVolid = created;
                submitConfig();
            },
            failure: () => me.unmask(),
        });
    },

    initComponent: function () {
        let me = this;

        let nodename = me.pveSelNode.data.node;
        if (!nodename) {
            throw 'no node name specified';
        }

        me.isCreate = !me.confid;

        let ipanel = Ext.create('PVE.qemu.TapeInputPanel', {
            confid: me.confid,
            nodename,
        });
        let vmid = me.pveSelNode.data.vmid;

        Ext.applyIf(me, {
            subject: gettext('Tape Drive'),
            items: [ipanel],
        });

        me.callParent();

        me.load({
            success: function (response) {
                let conf = response.result.data;
                ipanel.setVMConfig(conf);
                if (me.confid && conf[me.confid]) {
                    ipanel.setTape(conf[me.confid]);
                }
                ipanel.down('pveCcwDevnoField').setVMConfig(nodename, vmid);
            },
        });
    },
});

Ext.define('PVE.qemu.NetbootInputPanel', {
    extend: 'Proxmox.panel.InputPanel',
    alias: 'widget.pveQemuNetbootInputPanel',

    onlineHelp: 'qm_virtual_machines_settings',

    isCreate: false,

    onGetValues: function (values) {
        let me = this;
        let current = me.netboot ?? {};
        let refetch = me.isCreate || values.refetch || values.url !== current.url;

        let netboot;
        if (refetch) {
            netboot = { url: values.url, storage: values.storage };
        } else {
            netboot = { ...current };
        }
        if (values.once) {
            delete netboot.once;
        } else {
            netboot.once = 0;
        }

        let res = { netboot: PVE.Parser.printPropertyString(netboot, 'url') };
        let cmdline = me.down('field[name=cmdline]');
        if (!refetch || cmdline.isDirty()) {
            // a fetch sets the command line from the parameter file of the installer
            if (values.cmdline) {
                res['netboot-cmdline'] = values.cmdline;
            } else if (!me.isCreate) {
                res.delete = 'netboot-cmdline';
            }
        }
        return res;
    },

    setNetboot: function (value, cmdline) {
        let me = this;
        me.netboot = PVE.Parser.parsePropertyString(value, 'url');
        me.setValues({
            url: me.netboot.url,
            once: PVE.Parser.parseBoolean(me.netboot.once, true),
            cmdline: cmdline ?? '',
        });
        me.down('field[name=cmdline]').resetOriginalValue();
    },

    initComponent: function () {
        let me = this;

        me.items = [
            {
                xtype: 'proxmoxtextfield',
                name: 'url',
                fieldLabel: gettext('URL (.ins file)'),
                emptyText: 'https://…/generic.ins',
                regex: PVE.qemu.S390xMedia.urlRegex,
                regexText: gettext('An HTTP or HTTPS URL'),
                allowBlank: false,
                deleteEmpty: false,
            },
            {
                xtype: 'pveStorageSelector',
                name: 'storage',
                fieldLabel: gettext('Store files on'),
                storageContent: 'snippets',
                nodename: me.nodename,
                autoSelect: true,
                allowBlank: !me.isCreate,
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'refetch',
                fieldLabel: gettext('Fetch again'),
                hidden: me.isCreate,
                submitValue: true,
                uncheckedValue: 0,
            },
            {
                xtype: 'proxmoxtextfield',
                name: 'cmdline',
                fieldLabel: gettext('Kernel parameters'),
                emptyText: gettext('From the parameter file of the installer'),
                deleteEmpty: false,
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'once',
                fieldLabel: gettext('Boot once'),
                checked: true,
                uncheckedValue: 0,
            },
            {
                xtype: 'displayfield',
                userCls: 'pmx-hint',
                value: gettext(
                    'The kernel, initial RAM disk and parameter file listed in the .ins file are fetched once into the snippets of the storage. Booted once, the network boot is removed at the next start, as the installer sets the guest to re-IPL the installed system.',
                ),
            },
        ];

        me.callParent();
    },
});

Ext.define('PVE.qemu.NetbootEdit', {
    extend: 'Proxmox.window.Edit',

    backgroundDelay: 5,
    width: 500,

    initComponent: function () {
        let me = this;

        let nodename = me.pveSelNode.data.node;
        if (!nodename) {
            throw 'no node name specified';
        }

        me.isCreate = !me.confid;

        let ipanel = Ext.create('PVE.qemu.NetbootInputPanel', {
            isCreate: me.isCreate,
            nodename,
        });

        Ext.applyIf(me, {
            subject: gettext('Network Boot'),
            items: [ipanel],
        });

        me.callParent();

        if (!me.isCreate) {
            me.load({
                success: function (response) {
                    let conf = response.result.data;
                    if (conf.netboot) {
                        ipanel.setNetboot(conf.netboot, conf['netboot-cmdline']);
                    }
                },
            });
        }
    },
});

// The install media selection of the wizard on s390x nodes, instead of the CD/DVD drive.
Ext.define('PVE.qemu.S390xInstallMediaPanel', {
    extend: 'Proxmox.panel.InputPanel',
    alias: 'widget.pveQemuS390xInstallMediaPanel',

    insideWizard: true,

    viewModel: {
        data: {
            mediaType: 'netboot',
            machineList: [],
            // whether no storage of the node has the 'snippets' content type the network boot
            // needs (the 'local' storage of s390x installs has none)
            noSnippetsStorage: false,
        },
        formulas: {
            // CD/DVD drives only exist on the virtio machine
            cdAllowed: function (get) {
                let machine = get('current.machine');
                let list = get('machineList');
                if (!machine || machine === '__default__') {
                    machine = PVE.qemu.Architecture.getS390xNewVmMachine(list);
                }
                return PVE.qemu.Architecture.getS390xMachineClass(machine, list) === 'virtio';
            },
            // the fields must stay disabled on other nodes, where the panel is disabled
            isS390xNode: (get) => get('current.architecture') === 's390x',
            isNetboot: (get) => get('isS390xNode') && get('mediaType') === 'netboot',
            isTape: (get) => get('isS390xNode') && get('mediaType') === 'tape',
            isCD: (get) => get('isS390xNode') && get('mediaType') === 'iso',
            noSnippetsHint: (get) => get('isNetboot') && get('noSnippetsStorage'),
        },
    },

    onGetValues: function (values) {
        let me = this;
        let vm = me.getViewModel();
        let res = {};
        if (me.isDisabled()) {
            return res; // not an s390x node
        }
        let mediaType = vm.get('mediaType');
        if (mediaType === 'netboot') {
            res.netboot = PVE.Parser.printPropertyString(
                { url: values.netbooturl, storage: values.netbootstorage },
                'url',
            );
        } else if (mediaType === 'tape') {
            // the wizard makes it the IPL device of mainframe operating systems
            res.tape0 = PVE.Parser.printPropertyString(
                { file: values.tapeimage, devno: values.tapedevno },
                'file',
            );
        } else if (mediaType === 'iso' && vm.get('cdAllowed')) {
            let [bus, index] = PVE.qemu.Architecture.defaultCDDrive.s390x;
            res[`${bus}${index}`] = PVE.Parser.printQemuDrive({
                media: 'cdrom',
                file: values.cdimage,
            });
        }
        return res;
    },

    controller: {
        xclass: 'Ext.app.ViewController',

        onMediaChange: function (field, value) {
            if (value) {
                // a medium chosen by hand is kept when the storages of another node are loaded
                if (!this.selectingMedia) {
                    this.mediaChosen = true;
                }
                let vm = this.getViewModel();
                vm.set('mediaType', field.inputValue);
                // apply the bindings now: the wizard checks the validity of the tab on this
                // change, the fields of the other media must be disabled by then
                vm.notify();
            }
        },

        // The network boot is the default medium if a storage can hold its files. Without a
        // storage with 'snippets' content, it would start with an empty required field: then
        // the default is a tape, if there are tape images, else no medium.
        loadStorages: function (nodename) {
            let me = this;
            let view = me.getView();
            let vm = me.getViewModel();
            let request = (me.storageRequest = {});
            let current = () => !view.isDestroyed && me.storageRequest === request;
            Proxmox.Utils.API2Request({
                url: `/nodes/${nodename}/storage`,
                params: { enabled: 1 },
                method: 'GET',
                success: function ({ result }) {
                    if (!current()) {
                        return;
                    }
                    let storages = result.data ?? [];
                    let withContent = (type) =>
                        storages.filter((s) => (s.content ?? '').split(',').includes(type));
                    let noSnippets = withContent('snippets').length === 0;
                    vm.set('noSnippetsStorage', noSnippets);
                    if (!noSnippets) {
                        if (!me.mediaChosen) {
                            me.selectMedia('netboot');
                        }
                        return;
                    }
                    me.findTapeImage(nodename, withContent('iso'), (found) => {
                        if (current() && !me.mediaChosen) {
                            me.selectMedia(found ? 'tape' : 'none');
                        }
                    });
                },
            });
        },

        findTapeImage: function (nodename, storages, callback) {
            let pending = storages.length;
            let found = false;
            if (!pending) {
                callback(false);
                return;
            }
            let done = () => {
                if (--pending === 0) {
                    callback(found);
                }
            };
            storages.forEach((storage) =>
                Proxmox.Utils.API2Request({
                    url: `/nodes/${nodename}/storage/${storage.storage}/content`,
                    params: { content: 'iso' },
                    method: 'GET',
                    success: function ({ result }) {
                        let images = result.data ?? [];
                        if (images.some((v) => PVE.qemu.S390xMedia.isTapeImage(v.volid))) {
                            found = true;
                        }
                        done();
                    },
                    failure: done,
                }),
            );
        },

        selectMedia: function (mediaType) {
            let me = this;
            let radio = me.getView().down(`radiofield[inputValue=${mediaType}]`);
            if (radio && !radio.getValue()) {
                me.selectingMedia = true;
                radio.setValue(true);
                // the radio buttons are not rendered yet (the OS tab comes later), which leaves
                // the others checked without the DOM: uncheck them, or a click on the network
                // boot would not change anything
                me.getView()
                    .query('radiofield[name=mediaType]')
                    .forEach((other) => other !== radio && other.setValue(false));
                me.selectingMedia = false;
            }
        },

        init: function (view) {
            let me = this;
            let vm = this.getViewModel();
            vm.bind('{nodename}', (nodename) => {
                if (!nodename) {
                    return;
                }
                PVE.qemu.Architecture.loadS390xMachines(nodename, (list) => {
                    if (!view.isDestroyed) {
                        vm.set('machineList', list);
                    }
                });
                if (PVE.qemu.Architecture.getNodeArchitecture(nodename) === 's390x') {
                    me.loadStorages(nodename);
                }
            });
            // switching to a mainframe machine drops a selected CD/DVD image
            vm.bind('{cdAllowed}', (allowed) => {
                if (!allowed && vm.get('mediaType') === 'iso') {
                    view.down('radiofield[inputValue=none]').setValue(true);
                }
            });
        },

        control: {
            'radiofield[name=mediaType]': {
                change: 'onMediaChange',
            },
        },
    },

    items: [
        {
            xtype: 'radiofield',
            name: 'mediaType',
            inputValue: 'netboot',
            checked: true,
            submitValue: false,
            boxLabel: gettext('Use network boot (.ins file URL)'),
        },
        {
            xtype: 'proxmoxtextfield',
            name: 'netbooturl',
            // the fields of a medium line up: labels right-aligned, like the ISO selectors
            labelWidth: 120,
            labelAlign: 'right',
            fieldLabel: gettext('URL'),
            emptyText: 'https://…/generic.ins',
            regex: PVE.qemu.S390xMedia.urlRegex,
            regexText: gettext('An HTTP or HTTPS URL'),
            allowBlank: false,
            bind: {
                disabled: '{!isNetboot}',
                hidden: '{!isNetboot}',
            },
        },
        {
            xtype: 'pveStorageSelector',
            name: 'netbootstorage',
            labelWidth: 120,
            labelAlign: 'right',
            fieldLabel: gettext('Store files on'),
            storageContent: 'snippets',
            autoSelect: true,
            allowBlank: false,
            bind: {
                nodename: '{nodename}',
                disabled: '{!isNetboot}',
                hidden: '{!isNetboot}',
            },
        },
        {
            xtype: 'displayfield',
            userCls: 'pmx-hint',
            padding: '0 0 0 125',
            value: gettext(
                "No storage has the 'snippets' content type for the files of the network boot. Add it to a storage under Datacenter → Storage.",
            ),
            hidden: true,
            bind: {
                hidden: '{!noSnippetsHint}',
            },
        },
        {
            xtype: 'radiofield',
            name: 'mediaType',
            inputValue: 'tape',
            submitValue: false,
            boxLabel: gettext('Use tape image file (AWSTAPE)'),
        },
        {
            xtype: 'pveIsoSelector',
            name: 'tapeimage',
            labelWidth: 120,
            labelAlign: 'right',
            insideWizard: true,
            fileFilter: (rec) => PVE.qemu.S390xMedia.isTapeImage(rec.data.volid),
            fileLabel: gettext('Tape image'),
            tapeImages: true,
            bind: {
                nodename: '{nodename}',
                disabled: '{!isTape}',
                hidden: '{!isTape}',
            },
        },
        {
            xtype: 'pveCcwDevnoField',
            name: 'tapedevno',
            labelWidth: 120,
            labelAlign: 'right',
            kind: 'tape',
            confid: 'tape0',
            autoSuggest: false, // a new VM, the tape range starts there
            value: PVE.qemu.S390xMedia.defaultTapeDevno('tape0'),
            bind: {
                disabled: '{!isTape}',
                hidden: '{!isTape}',
            },
        },
        {
            xtype: 'radiofield',
            name: 'mediaType',
            inputValue: 'iso',
            submitValue: false,
            boxLabel: gettext('Use CD/DVD disc image file (iso), virtio machine only'),
            bind: {
                disabled: '{!cdAllowed}',
            },
        },
        {
            xtype: 'pveIsoSelector',
            name: 'cdimage',
            labelWidth: 120,
            labelAlign: 'right',
            insideWizard: true,
            fileFilter: (rec) => !PVE.qemu.S390xMedia.isTapeImage(rec.data.volid),
            bind: {
                nodename: '{nodename}',
                disabled: '{!isCD}',
                hidden: '{!isCD}',
            },
        },
        {
            xtype: 'radiofield',
            name: 'mediaType',
            inputValue: 'none',
            submitValue: false,
            boxLabel: gettext('Do not use any media'),
        },
    ],
});
