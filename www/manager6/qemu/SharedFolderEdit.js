// Shared folders of s390x VMs. A shared folder is one host directory (a directory mapping) the
// guest can use, in one of several types. Only the type 'SCLP file access' is available on s390x
// so far (Virtiofs needs a PCI device): the guest reads files by name through the SCLP
// interface, as installers of mainframe operating systems and Linux do with installation media.
// It is the 'sclpfile' option, at most one per VM.
Ext.define('PVE.qemu.SharedFolder', {
    singleton: true,

    sclpFileText: gettext('SCLP file access'),

    // the header of the hardware row, also the name of the IPL device
    sclpFileHeader: function () {
        return `${gettext('Shared Folder')} (${PVE.qemu.SharedFolder.sclpFileText})`;
    },

    // the types a VM can get: [config key, text]
    getTypes: function () {
        return [['sclpfile', PVE.qemu.SharedFolder.sclpFileText]];
    },

    parseSclpFile: function (value) {
        let res = PVE.Parser.parsePropertyString(value ?? '', 'dirid') ?? {};
        return {
            dirid: res.dirid,
            readonly: PVE.Parser.parseBoolean(res.readonly, true),
        };
    },

    renderSclpFile: function (value) {
        if (!value) {
            return '';
        }
        let { dirid, readonly } = PVE.qemu.SharedFolder.parseSclpFile(value);
        let mode = readonly ? gettext('read-only') : gettext('read/write');
        return `${Ext.htmlEncode(dirid ?? '')}, ${mode}`;
    },
});

Ext.define('PVE.qemu.SclpFileInputPanel', {
    extend: 'Proxmox.panel.InputPanel',
    xtype: 'pveSclpFileInputPanel',

    onGetValues: function (values) {
        // the type is the option: 'sclpfile'
        let sclpfile = {
            dirid: values.dirid,
            readonly: values.readonly ? 1 : 0,
        };
        return { sclpfile: PVE.Parser.printPropertyString(sclpfile, 'dirid') };
    },

    initComponent: function () {
        let me = this;

        me.nodename = me.pveSelNode.data.node;
        if (!me.nodename) {
            throw 'no node name specified';
        }
        let types = PVE.qemu.SharedFolder.getTypes();
        me.items = [
            {
                xtype: 'proxmoxKVComboBox',
                name: 'type',
                fieldLabel: gettext('Type'),
                comboItems: types,
                value: types[0][0],
                allowBlank: false,
            },
            {
                xtype: 'pveDirMapSelector',
                name: 'dirid',
                fieldLabel: gettext('Directory ID'),
                emptyText: gettext('Mapping ID'),
                nodename: me.nodename,
                allowBlank: false,
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'readonly',
                fieldLabel: gettext('Read-only'),
                checked: true,
            },
            {
                xtype: 'displayfield',
                userCls: 'pmx-hint',
                value: gettext(
                    'The guest reads files by name, as from installation media. One per VM.',
                ),
            },
            {
                xtype: 'displayfield',
                userCls: 'pmx-hint',
                value: gettext(
                    'Directory Mappings can be managed under Datacenter -> Directory Mappings',
                ),
            },
        ];
        me.callParent();
    },
});

Ext.define('PVE.qemu.SharedFolderEdit', {
    extend: 'Proxmox.window.Edit',

    subject: gettext('Shared Folder'),
    width: 450,

    initComponent: function () {
        let me = this;

        // always the 'sclpfile' option, the only type so far
        me.isCreate = !me.confid;

        let ipanel = Ext.create('PVE.qemu.SclpFileInputPanel', {
            pveSelNode: me.pveSelNode,
            isCreate: me.isCreate,
        });

        Ext.applyIf(me, {
            items: ipanel,
        });

        me.callParent();

        if (me.isCreate) {
            return;
        }
        me.load({
            success: function (response) {
                let value = response.result.data.sclpfile;
                if (!value) {
                    Ext.Msg.alert(gettext('Error'), gettext('No shared folder configured'));
                    me.close();
                    return;
                }
                ipanel.setValues(PVE.qemu.SharedFolder.parseSclpFile(value));
            },
        });
    },
});
