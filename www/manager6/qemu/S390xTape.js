// AWS tapes of s390x VMs: the limits of a tape drive, new (scratch) tapes, and loading and
// unloading the medium of a tape drive. Tape images (AWSTAPE, '.aws') are ISO images of a
// storage, shared media like ISOs.

Ext.define('PVE.qemu.S390xTape', {
    singleton: true,

    // A tape name: the characters of storage file names, not starting with a dot; '.aws' is
    // added if missing.
    nameRegex: /^[a-zA-Z0-9_+-][a-zA-Z0-9_.+-]*$/,

    fileName: (name) => (/\.aws$/i.test(name) ? name : `${name}.aws`),

    // The block ID of the 3480 and 3490 identities numbers 22 bits of blocks, that of the
    // others 32 bits: the most blocks and tape marks a volume can hold.
    maxBlocks: (ident) => (['3480', '3490'].includes(ident) ? 4194303 : 4294967295),

    // 'rw' of the drive config: the guest can write to the tape
    isWritable: (tape) => PVE.Parser.parseBoolean(tape?.rw, false),

    // Writable tapes change shared content of their storage: needs the privilege of an upload.
    canWrite: () => !!Ext.state.Manager.get('GuiCap').storage['Datastore.AllocateTemplate'],

    // A volume size of the config ('800M', '2G', bytes without a unit) in MiB, for the fields.
    parseSizeMiB: function (value) {
        let match = /^(\d+(?:\.\d+)?)([KMGT])?$/i.exec(`${value ?? ''}`);
        if (!match) {
            return undefined;
        }
        let exponent = { K: 1, M: 2, G: 3, T: 4 }[match[2]?.toUpperCase()] ?? 0;
        return Math.ceil((parseFloat(match[1]) * 1024 ** exponent) / 1024 ** 2);
    },

    // in bytes: the config shows it with a unit again ('64M')
    printSize: (mib) => `${mib * 1024 * 1024}`,

    // The drive config 'tape' (parsed) with its volume sizes in bytes, to be printed again: the
    // config takes bytes or a unit, and any other form would read as another size.
    sizesInBytes: function (tape) {
        let res = { ...tape };
        for (const key of ['capacity', 'eot-margin']) {
            let match = /^(\d+)(?:([KMGT])(?:iB)?)?$/.exec(`${res[key] ?? ''}`);
            if (match) {
                let exponent = { K: 1, M: 2, G: 3, T: 4 }[match[2]] ?? 0;
                res[key] = `${parseInt(match[1], 10) * 1024 ** exponent}`;
            }
        }
        return res;
    },

    // Create the tape image 'filename' (with '.aws') on a storage, empty or a copy of the tape
    // 'source', in a task. 'success' gets the volume ID of the new tape once the task is done.
    createTape: function ({ nodename, storage, filename, source, success, failure }) {
        let params = { filename };
        if (source) {
            params.source = source;
        }
        Proxmox.Utils.API2Request({
            url: `/nodes/${nodename}/storage/${storage}/tape`,
            method: 'POST',
            params,
            success: ({ result }) =>
                Ext.create('Proxmox.window.TaskProgress', {
                    autoShow: true,
                    upid: result.data,
                    taskDone: (ok) => {
                        if (ok) {
                            success(`${storage}:iso/${filename}`);
                        } else {
                            failure?.();
                        }
                    },
                }),
            failure: (response) => {
                Ext.Msg.alert(gettext('Error'), response.htmlStatus);
                failure?.(response);
            },
        });
    },

    // The medium text of a tape drive: the volume and whether it is writable.
    renderMedium: function (tape) {
        if (!tape.file || tape.file === 'none') {
            return gettext('No tape loaded');
        }
        let mode = PVE.qemu.S390xTape.isWritable(tape) ? gettext('writable') : gettext('read-only');
        return `${tape.file} (${mode})`;
    },

    // How the drive of a running VM differs from its config, or undefined. 'status' is the entry
    // of the drive in the 'tapes' of the VM status: loaded, file, read-only, and medium (the
    // configured volume, if that is the file in the drive).
    statusNote: function (value, status) {
        if (!status) {
            return undefined;
        }
        let tape = PVE.Parser.parsePropertyString(value ?? 'none', 'file');
        let configured = !!tape.file && tape.file !== 'none';
        // JSON booleans of the API: 0 or 1
        let flag = (v) => v === true || `${v}` === '1';
        if (!flag(status.loaded)) {
            // the guest unloaded it (Rewind Unload)
            return configured ? gettext('Not in the drive: unloaded by the guest') : undefined;
        }
        if (!status.medium) {
            let file = (status.file ?? '').replace(/^.*\//, '');
            return Ext.String.format(gettext('In the drive: {0}'), file);
        }
        let readOnly = flag(status['read-only']);
        if (readOnly === PVE.qemu.S390xTape.isWritable(tape)) {
            return readOnly
                ? gettext('Write-protected in the drive')
                : gettext('Writable in the drive');
        }
        return undefined;
    },

    // The row of a tape drive in the hardware view: the config, and how the drive of the running
    // VM differs.
    renderDrive: function (value, key, status) {
        let text = PVE.qemu.S390xMedia.renderTape(value, key);
        let note = PVE.qemu.S390xTape.statusNote(value, status);
        if (note) {
            text += ` <i class="fa fa-exclamation-triangle warning"></i> ${Ext.htmlEncode(note)}`;
        }
        return text;
    },
});

// The tape images of all storages of a node with ISO images, e.g. the source of a copy.
Ext.define('PVE.form.TapeImageSelector', {
    extend: 'Proxmox.form.ComboGrid',
    alias: 'widget.pveTapeImageSelector',

    nodename: undefined,

    valueField: 'volid',
    displayField: 'volid',
    editable: true,
    anyMatch: true,
    forceSelection: true,
    queryMode: 'local',

    listConfig: {
        width: 600,
        columns: [
            {
                header: gettext('Tape image'),
                dataIndex: 'volid',
                flex: 1,
                renderer: Ext.htmlEncode,
            },
            {
                header: gettext('Size'),
                dataIndex: 'size',
                width: 100,
                renderer: Proxmox.Utils.format_size,
            },
        ],
    },

    loadImages: function () {
        let me = this;
        let images = [];
        let done = () => {
            if (!me.isDestroyed) {
                me.getStore().loadData(images);
            }
        };
        Proxmox.Utils.API2Request({
            url: `/nodes/${me.nodename}/storage`,
            params: { enabled: 1, content: 'iso' },
            method: 'GET',
            success: ({ result }) => {
                let storages = result.data ?? [];
                let pending = storages.length;
                if (!pending) {
                    done();
                    return;
                }
                let finish = () => {
                    if (--pending === 0) {
                        done();
                    }
                };
                storages.forEach(({ storage }) =>
                    Proxmox.Utils.API2Request({
                        url: `/nodes/${me.nodename}/storage/${storage}/content`,
                        params: { content: 'iso' },
                        method: 'GET',
                        success: ({ result: content }) => {
                            images.push(
                                ...(content.data ?? []).filter((v) =>
                                    PVE.qemu.S390xMedia.isTapeImage(v.volid),
                                ),
                            );
                            finish();
                        },
                        failure: finish,
                    }),
                );
            },
        });
    },

    initComponent: function () {
        let me = this;
        me.store = Ext.create('Ext.data.Store', {
            fields: ['volid', 'size'],
            sorters: 'volid',
        });
        me.callParent();
        if (me.nodename) {
            me.loadImages();
        }
    },
});

// The storage, name and optional source of a new tape. Used by the tape drive dialog and the
// storage content view.
Ext.define('PVE.form.TapeCreateFields', {
    extend: 'Ext.container.Container',
    alias: 'widget.pveTapeCreateFields',

    nodename: undefined,
    // a fixed storage (content view) instead of a storage selector
    storage: undefined,
    labelWidth: undefined,
    labelAlign: undefined,

    layout: {
        type: 'vbox',
        align: 'stretch',
    },

    // { storage, filename, source } or undefined while invalid
    getTape: function () {
        let me = this;
        let name = me.down('field[name=tapename]');
        let storage = me.storage ?? me.down('field[name=tapestorage]')?.getValue();
        if (!name.isValid() || !storage) {
            return undefined;
        }
        return {
            storage,
            filename: PVE.qemu.S390xTape.fileName(name.getValue()),
            // an empty grid combo box gives []
            source: [me.down('field[name=tapesource]').getValue()].flat()[0] || undefined,
        };
    },

    setDisabled: function (disabled) {
        let me = this;
        me.query('field').forEach((field) => field.setDisabled(disabled));
        return me.callParent([disabled]);
    },

    initComponent: function () {
        let me = this;

        let labels = { labelWidth: me.labelWidth, labelAlign: me.labelAlign };
        me.items = [];
        if (!me.storage) {
            me.items.push({
                xtype: 'pveStorageSelector',
                name: 'tapestorage',
                submitValue: false,
                fieldLabel: gettext('Storage'),
                ...labels,
                storageContent: 'iso',
                nodename: me.nodename,
                autoSelect: true,
                allowBlank: false,
            });
        }
        me.items.push(
            {
                xtype: 'proxmoxtextfield',
                name: 'tapename',
                submitValue: false,
                fieldLabel: gettext('Tape name'),
                ...labels,
                emptyText: 'SCRATCH1.aws',
                allowBlank: false,
                maxLength: 200,
                regex: PVE.qemu.S390xTape.nameRegex,
                regexText: gettext('Letters, digits and - . + _ only'),
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        "The file name of the tape image, '.aws' is added if missing.",
                    ),
                },
            },
            {
                xtype: 'pveTapeImageSelector',
                name: 'tapesource',
                submitValue: false,
                fieldLabel: gettext('Copy of'),
                ...labels,
                nodename: me.nodename,
                allowBlank: true,
                emptyText: gettext('None (empty tape)'),
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'Empty: a blank scratch tape, which the guest initialises (labels) when it first writes to it. Or a copy of a tape of any storage of the node, for example a template tape.',
                    ),
                },
            },
        );

        me.callParent();
    },
});

// Create a tape image on a storage (content view of the ISO and tape images of s390x nodes).
Ext.define('PVE.window.TapeCreate', {
    extend: 'Proxmox.window.Edit',
    alias: 'widget.pveTapeCreateWindow',

    subject: gettext('Tape'),
    isCreate: true,
    method: 'POST',
    showProgress: true,
    width: 450,

    nodename: undefined,
    storage: undefined,

    initComponent: function () {
        let me = this;

        if (!me.nodename) {
            throw 'no node name specified';
        }

        me.url = `/nodes/${me.nodename}/storage/${me.storage}/tape`;
        me.items = [
            {
                xtype: 'inputpanel',
                onGetValues: () => {
                    let tape = me.down('pveTapeCreateFields').getTape();
                    let res = { filename: tape?.filename };
                    if (tape?.source) {
                        res.source = tape.source;
                    }
                    return res;
                },
                items: [
                    {
                        xtype: 'pveTapeCreateFields',
                        nodename: me.nodename,
                        storage: me.storage,
                    },
                    {
                        xtype: 'displayfield',
                        userCls: 'pmx-hint',
                        value: gettext(
                            'Load it writable into a tape drive of a VM (Hardware → Tape) for the guest to write to it.',
                        ),
                    },
                ],
            },
        ];

        me.callParent();
    },
});

// Load a tape into a drive, or change it, also while the VM runs: medium and write access.
// The drive settings (address, type, volume limits) stay as they are.
Ext.define('PVE.qemu.TapeLoadInputPanel', {
    extend: 'Proxmox.panel.InputPanel',
    alias: 'widget.pveQemuTapeLoadInputPanel',

    onlineHelp: 'qm_virtual_machines_settings',

    confid: undefined,
    nodename: undefined,
    // the config value of the drive, parsed in 'tape'
    value: undefined,
    tape: undefined,
    // the state of the drive of a running VM (see PVE.qemu.S390xTape.statusNote)
    status: undefined,
    running: false,

    onGetValues: function (values) {
        let me = this;
        let tape = { ...PVE.qemu.S390xTape.sizesInBytes(me.tape), file: values.tapeimage };
        // without the privilege to change it, the write access stays
        if (values.rw !== undefined) {
            if (values.rw) {
                tape.rw = 1;
            } else {
                delete tape.rw;
            }
        }
        return { [me.confid]: PVE.Parser.printPropertyString(tape, 'file') };
    },

    initComponent: function () {
        let me = this;
        let loaded = me.tape.file && me.tape.file !== 'none';

        let loadedText = PVE.qemu.S390xTape.renderMedium(me.tape);
        let note = PVE.qemu.S390xTape.statusNote(me.value, me.status);
        if (note) {
            loadedText += ` - ${note}`;
        }

        me.items = [
            {
                xtype: 'displayfield',
                fieldLabel: gettext('Loaded'),
                value: Ext.htmlEncode(loadedText),
            },
            {
                xtype: 'pveIsoSelector',
                name: 'tapeimage',
                nodename: me.nodename,
                fileFilter: (rec) => PVE.qemu.S390xMedia.isTapeImage(rec.data.volid),
                fileLabel: gettext('Tape image'),
                tapeImages: true,
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'rw',
                fieldLabel: gettext('Writable'),
                boxLabel: gettext('The guest can write to the tape'),
                checked: PVE.qemu.S390xTape.isWritable(me.tape),
                // writing to shared content of the storage, like an upload
                disabled: !PVE.qemu.S390xTape.canWrite(),
                uncheckedValue: 0,
                listeners: {
                    change: (field, value) =>
                        me
                            .down('#rwHint')
                            .setHidden(
                                !me.running || value === PVE.qemu.S390xTape.isWritable(me.tape),
                            ),
                },
            },
            {
                xtype: 'displayfield',
                itemId: 'rwHint',
                userCls: 'pmx-hint',
                hidden: true,
                value: gettext(
                    'Applied at once: the tape is remounted in the guest (unloaded and loaded again at the load point) with the new write access.',
                ),
            },
        ];

        me.callParent();

        if (loaded) {
            // offer the loaded tape, its storage selected
            me.down('pveIsoSelector').setValue(me.tape.file);
        }
    },
});

Ext.define('PVE.qemu.TapeLoad', {
    extend: 'Proxmox.window.Edit',

    backgroundDelay: 5,
    width: 500,

    confid: undefined,
    // the config value of the drive, and its state if the VM runs
    value: undefined,
    status: undefined,

    initComponent: function () {
        let me = this;

        let nodename = me.pveSelNode.data.node;
        if (!nodename) {
            throw 'no node name specified';
        }
        let tape = PVE.Parser.parsePropertyString(me.value ?? 'none', 'file');

        Ext.apply(me, {
            title: `${gettext('Load tape')}: ${me.confid}`,
            isCreate: false,
            submitText: gettext('Load'),
            items: [
                {
                    xtype: 'pveQemuTapeLoadInputPanel',
                    confid: me.confid,
                    nodename,
                    value: me.value,
                    tape,
                    status: me.status,
                    running: !!me.pveSelNode.data.running,
                },
            ],
        });

        me.callParent();
    },
});

Ext.define('PVE.qemu.S390xTapeActions', {
    singleton: true,

    // Unload the tape of drive 'confid' (config value 'value') of the VM at 'url' (the config
    // API URL). The drive stays, empty.
    unload: function ({ url, confid, value, callback }) {
        let tape = PVE.Parser.parsePropertyString(value ?? 'none', 'file');
        if (!tape.file || tape.file === 'none') {
            return;
        }
        Ext.Msg.confirm(
            gettext('Confirm'),
            Ext.String.format(
                gettext('Unload the tape {0} from {1}?'),
                `'${Ext.htmlEncode(tape.file)}'`,
                confid,
            ),
            (button) => {
                if (button !== 'yes') {
                    return;
                }
                // the drive keeps its write access, for the next tape loaded
                let empty = { ...PVE.qemu.S390xTape.sizesInBytes(tape), file: 'none' };
                Proxmox.Utils.API2Request({
                    url,
                    method: 'POST',
                    params: {
                        [confid]: PVE.Parser.printPropertyString(empty, 'file'),
                        background_delay: 5,
                    },
                    success: ({ result }) => {
                        if (result.data) {
                            Ext.create('Proxmox.window.TaskProgress', {
                                autoShow: true,
                                upid: result.data,
                                taskDone: callback,
                            });
                        } else {
                            callback?.();
                        }
                    },
                    failure: (response) => Ext.Msg.alert(gettext('Error'), response.htmlStatus),
                });
            },
        );
    },
});
